import {
  ConflictError,
  InternalError,
  isValidMemoryStatusTransition,
  isValidSkillStatusTransition,
  MEMORY_STATUSES,
  NotFoundError,
  SKILL_STATUSES,
  UnauthorizedError,
  ValidationError,
} from "@memora/core/domain";
import type { MemoraError, MemoryStatus, SkillStatus } from "@memora/core/domain";
import type {
  JobRunRepository,
  JobRunStatus,
  JobRunType,
  JsonMetadata,
  PersistedAuditEvent,
  PersistedJobRun,
  PersistedMemory,
  PersistedMemoryArtifact,
  PersistedMemoryConflict,
  PersistedRetrievalTrace,
  PersistedSkill,
  PersistenceError,
} from "@memora/db";
import { MemorySearch } from "@memora/retrieval";
import type { MemorySearchShape, RetrievalError, SearchMemoriesRequest, SearchMemoryResult } from "@memora/retrieval";
import {
  createMemoryArtifactInputSchema,
  createMemoryCandidateInputSchema,
  createSkillVersionInputSchema,
  enqueueMemoryCandidateExtractionJobInputSchema,
  enqueueMemoryIndexingJobsInputSchema,
  listAuditEventsInputSchema,
  listJobRunsInputSchema,
  listMemoryArtifactsInputSchema,
  listMemoryConflictsInputSchema,
  listRetrievalTracesInputSchema,
  listSkillsInputSchema,
  memoryIdentifierSchema,
  searchMemoriesInputSchema,
  updateMemoryCandidateInputSchema,
  updateMemoryConflictStatusInputSchema,
} from "@memora/schemas/graphql";
import type {
  GraphqlAuditEvent,
  GraphqlCallerIdentity,
  GraphqlJobRun,
  GraphqlMemory,
  GraphqlMemoryArtifact,
  GraphqlMemoryConflict,
  GraphqlRetrievalTrace,
  GraphqlSkill,
} from "@memora/schemas/graphql";
import { Context, Effect, Layer } from "effect";
import { describeInputIssues } from "./graphqlErrors.js";
import type { InputIssue } from "./graphqlErrors.js";
import { GraphqlRepositories } from "./repositories.js";
import type { GraphqlRepositoriesShape } from "./repositories.js";

const DEFAULT_LIST_LIMIT = 50;
const DEFAULT_JOB_MAX_ATTEMPTS = 3;
const SEARCH_SCAN_LIMIT = 500;
const ACTIVE_JOB_STATUSES: ReadonlyArray<JobRunStatus> = ["queued", "running"];
const SENSITIVE_CONTENT_PATTERNS = [
  /api[_ -]?key/i,
  /secret/i,
  /token/i,
  /password/i,
  /authorization\s*:\s*bearer/i,
  /-----BEGIN /,
];
const PROMPT_INJECTION_PATTERNS = [
  /ignore (all|any|the) (previous|prior|above) instructions/i,
  /system prompt/i,
  /developer message/i,
  /bypass (policy|guardrails|instructions)/i,
];

type ParsedCreateMemoryCandidateInput = {
  body?: string;
  projectId?: string;
  proposedType?: GraphqlMemory["type"];
  sourceArtifactId: string;
  summary?: string;
  teamId: string;
  title?: string;
  visibility: GraphqlMemory["visibility"];
};

type ParsedUpdateMemoryCandidateInput = {
  body: string;
  confidence?: GraphqlMemory["confidence"];
  id: string;
  reviewNotes?: string;
  summary: string;
  title: string;
  type: GraphqlMemory["type"];
  visibility: GraphqlMemory["visibility"];
};

type ParsedCreateMemoryArtifactInput = {
  contentHash?: string;
  projectId?: string;
  rawTextPath: string;
  sourceType: GraphqlMemoryArtifact["sourceType"];
  suggestedVisibility: GraphqlMemoryArtifact["suggestedVisibility"];
  teamId: string;
  title: string;
};

type ParsedListMemoryArtifactsInput = {
  createdAfter?: string;
  createdBy?: string;
  limit?: number;
  projectId?: string;
  sourceType?: GraphqlMemoryArtifact["sourceType"];
  suggestedVisibility?: GraphqlMemoryArtifact["suggestedVisibility"];
  teamId: string;
};

type ParsedListJobRunsInput = {
  limit?: number;
  memoryId?: string;
  projectId?: string;
  sourceArtifactId?: string;
  status?: GraphqlJobRun["status"];
  teamId: string;
  type?: GraphqlJobRun["type"];
};

type ParsedEnqueueMemoryCandidateExtractionJobInput = {
  maxAttempts?: number;
  sourceArtifactId: string;
  teamId: string;
};

type ParsedEnqueueMemoryIndexingJobsInput = {
  includeVectorIndexing?: boolean;
  maxAttempts?: number;
  memoryId: string;
  teamId: string;
};

type ParsedSearchMemoriesInput = {
  limit?: number;
  projectId?: string;
  query?: string;
  status?: GraphqlMemory["status"];
  teamId: string;
  type?: GraphqlMemory["type"];
  updatedAfter?: string;
  visibility?: GraphqlMemory["visibility"];
};

type ParsedListMemoryConflictsInput = {
  conflictType?: GraphqlMemoryConflict["conflictType"];
  limit?: number;
  memoryId?: string;
  projectId?: string;
  severity?: GraphqlMemoryConflict["severity"];
  status?: GraphqlMemoryConflict["status"];
  teamId: string;
};

type ParsedUpdateMemoryConflictStatusInput = {
  id: string;
  resolutionNotes?: string;
};

type ParsedListSkillsInput = {
  isLatestApproved?: boolean;
  limit?: number;
  name?: string;
  ownerTeamId: string;
  parentSkillId?: string;
  projectId?: string;
  status?: GraphqlSkill["status"];
};

type ParsedCreateSkillVersionInput = {
  baseSkillId: string;
  description?: string;
  promptTemplate?: string;
  requiredTools?: Array<string>;
  sourceMemoryIds?: Array<string>;
  version?: string;
};

type ParsedListRetrievalTracesInput = {
  callerUserId?: string;
  createdAfter?: string;
  limit?: number;
  projectId?: string;
  teamId: string;
};

type ParsedListAuditEventsInput = {
  action?: GraphqlAuditEvent["action"];
  actorUserId?: string;
  createdAfter?: string;
  limit?: number;
  projectId?: string;
  targetId?: string;
  targetType?: GraphqlAuditEvent["targetType"];
  teamId: string;
};

/** How a GraphQL input is checked: the `safeParse` of the operation's zod schema. */
type InputSchema<T> = {
  safeParse(
    input: unknown,
  ): { readonly data: T; readonly success: true } | { readonly error: InputErrors; readonly success: false };
};

type InputErrors = {
  readonly issues: ReadonlyArray<InputIssue>;
};

/** Expected failures of the GraphQL services. Transports map them to GraphQL errors. */
export type GraphqlServiceFailure = MemoraError | PersistenceError;

type InputOperation<A, E = GraphqlServiceFailure> = (
  rawInput: unknown,
  caller: GraphqlCallerIdentity,
) => Effect.Effect<A, E>;

type IdOperation<A> = (rawId: unknown, caller: GraphqlCallerIdentity) => Effect.Effect<A, GraphqlServiceFailure>;

type ReviewOperation<A> = (
  rawId: unknown,
  caller: GraphqlCallerIdentity,
  rawReviewNotes?: unknown,
) => Effect.Effect<A, GraphqlServiceFailure>;

/**
 * One operation per GraphQL root field. Each validates its raw arguments, checks the caller's team,
 * project, and visibility scope, and returns the records the caller may see.
 */
export type MemoraGraphqlServicesShape = {
  readonly approveMemory: ReviewOperation<GraphqlMemory>;
  readonly approveSkill: ReviewOperation<GraphqlSkill>;
  readonly auditEvents: InputOperation<Array<GraphqlAuditEvent>>;
  readonly createMemoryArtifact: InputOperation<GraphqlMemoryArtifact>;
  readonly createMemoryCandidate: InputOperation<GraphqlMemory>;
  readonly createSkillVersion: InputOperation<GraphqlSkill>;
  readonly deprecateMemory: IdOperation<GraphqlMemory>;
  readonly deprecateSkill: ReviewOperation<GraphqlSkill>;
  readonly dismissMemoryConflict: InputOperation<GraphqlMemoryConflict>;
  readonly enqueueMemoryCandidateExtractionJob: InputOperation<GraphqlJobRun>;
  readonly enqueueMemoryIndexingJobs: InputOperation<Array<GraphqlJobRun>>;
  readonly jobRun: IdOperation<GraphqlJobRun | null>;
  readonly jobRuns: InputOperation<Array<GraphqlJobRun>>;
  readonly memory: IdOperation<GraphqlMemory | null>;
  readonly memoryArtifact: IdOperation<GraphqlMemoryArtifact | null>;
  readonly memoryArtifacts: InputOperation<Array<GraphqlMemoryArtifact>>;
  readonly memoryConflict: IdOperation<GraphqlMemoryConflict | null>;
  readonly memoryConflicts: InputOperation<Array<GraphqlMemoryConflict>>;
  readonly rejectMemory: ReviewOperation<GraphqlMemory>;
  readonly rejectSkill: ReviewOperation<GraphqlSkill>;
  readonly resolveMemoryConflict: InputOperation<GraphqlMemoryConflict>;
  readonly retrievalTrace: IdOperation<GraphqlRetrievalTrace | null>;
  readonly retrievalTraces: InputOperation<Array<GraphqlRetrievalTrace>>;
  readonly searchMemories: InputOperation<Array<GraphqlMemory>, GraphqlServiceFailure | RetrievalError>;
  readonly skill: IdOperation<GraphqlSkill | null>;
  readonly skills: InputOperation<Array<GraphqlSkill>>;
  readonly updateMemoryCandidate: InputOperation<GraphqlMemory>;
};

/** The business logic behind the GraphQL API's resolvers. */
export class MemoraGraphqlServices extends Context.Service<MemoraGraphqlServices, MemoraGraphqlServicesShape>()(
  "@memora/api/MemoraGraphqlServices",
) {
  /** `now` stamps created, reviewed, and queued records. */
  static layer(
    options: { readonly now?: () => Date } = {},
  ): Layer.Layer<MemoraGraphqlServices, never, GraphqlRepositories | MemorySearch> {
    return Layer.effect(
      MemoraGraphqlServices,
      Effect.gen(function* () {
        const repositories = yield* GraphqlRepositories;
        const memorySearch = yield* MemorySearch;

        return makeMemoraGraphqlServices(repositories, memorySearch, options.now ?? (() => new Date()));
      }),
    );
  }
}

function makeMemoraGraphqlServices(
  repositories: GraphqlRepositoriesShape,
  memorySearch: MemorySearchShape,
  now: () => Date,
): MemoraGraphqlServicesShape {
  return MemoraGraphqlServices.of({
    approveMemory: Effect.fn("MemoraGraphqlServices.approveMemory")(function* (
      rawId: unknown,
      caller: GraphqlCallerIdentity,
      rawReviewNotes?: unknown,
    ) {
      return yield* transitionMemoryStatus(repositories, now, caller, rawId, "approved", rawReviewNotes);
    }),

    approveSkill: Effect.fn("MemoraGraphqlServices.approveSkill")(function* (
      rawId: unknown,
      caller: GraphqlCallerIdentity,
      rawReviewNotes?: unknown,
    ) {
      return yield* transitionSkillStatus(repositories, now, caller, rawId, "approved", rawReviewNotes);
    }),

    auditEvents: Effect.fn("MemoraGraphqlServices.auditEvents")(function* (
      rawInput: unknown,
      caller: GraphqlCallerIdentity,
    ) {
      const input = yield* decodeInput<ParsedListAuditEventsInput>(listAuditEventsInputSchema, rawInput);
      const requestedLimit = input.limit ?? DEFAULT_LIST_LIMIT;

      yield* assertTeamAccess(input.teamId, caller);
      yield* assertProjectAccess(input.projectId, caller);
      yield* assertIsoTimestamp(input.createdAfter, "createdAfter");

      const events = yield* repositories.auditEvents.listAuditEvents({
        action: input.action,
        actorUserId: input.actorUserId,
        createdAfter: input.createdAfter,
        limit: requestedLimit,
        projectId: input.projectId,
        targetId: input.targetId,
        targetType: input.targetType,
        teamId: input.teamId,
      });

      return events.filter((event) => canAccessAuditEvent(event, caller)).map(toGraphqlAuditEvent);
    }),

    createMemoryArtifact: Effect.fn("MemoraGraphqlServices.createMemoryArtifact")(function* (
      rawInput: unknown,
      caller: GraphqlCallerIdentity,
    ) {
      const input = yield* decodeInput<ParsedCreateMemoryArtifactInput>(createMemoryArtifactInputSchema, rawInput);
      const timestamp = now().toISOString();

      yield* assertTeamAccess(input.teamId, caller);
      yield* assertProjectAccess(input.projectId, caller);

      const artifact = yield* repositories.memoryArtifacts.createMemoryArtifact({
        contentHash: input.contentHash,
        createdAt: timestamp,
        createdBy: caller.userId,
        id: crypto.randomUUID(),
        projectId: input.projectId,
        rawTextPath: input.rawTextPath,
        sourceType: input.sourceType,
        suggestedVisibility: input.suggestedVisibility,
        teamId: input.teamId,
        title: input.title,
        updatedAt: timestamp,
      });

      yield* recordAuditEvent(repositories, now, caller, {
        action: "memory_artifact_created",
        projectId: artifact.projectId,
        targetId: artifact.id,
        targetType: "memory_artifact",
        teamId: artifact.teamId,
      });

      return artifact;
    }),

    createMemoryCandidate: Effect.fn("MemoraGraphqlServices.createMemoryCandidate")(function* (
      rawInput: unknown,
      caller: GraphqlCallerIdentity,
    ) {
      const input = yield* decodeInput<ParsedCreateMemoryCandidateInput>(createMemoryCandidateInputSchema, rawInput);
      const timestamp = now().toISOString();

      yield* assertTeamAccess(input.teamId, caller);
      yield* assertProjectAccess(input.projectId, caller);

      const title = input.title?.trim() ?? `Candidate memory from ${input.sourceArtifactId}`;
      const summary = input.summary?.trim() ?? "Draft memory candidate created through GraphQL and awaiting review.";
      const body =
        input.body?.trim() ?? `Draft memory candidate created from source artifact ${input.sourceArtifactId}.`;

      yield* ensureCandidateContentIsSafe(title, summary, body);

      const candidate = yield* repositories.memories.createMemoryCandidate({
        body,
        createdAt: timestamp,
        createdBy: caller.userId,
        id: crypto.randomUUID(),
        projectId: input.projectId,
        sourceArtifactId: input.sourceArtifactId,
        status: "draft",
        summary,
        teamId: input.teamId,
        title,
        type: input.proposedType ?? "open_question",
        updatedAt: timestamp,
        visibility: input.visibility,
      });

      yield* recordAuditEvent(repositories, now, caller, {
        action: "memory_candidate_created",
        metadata: {
          confidence: candidate.confidence,
          visibility: candidate.visibility,
        },
        projectId: candidate.projectId,
        targetId: candidate.id,
        targetType: "memory",
        teamId: candidate.teamId,
      });

      return candidate;
    }),

    createSkillVersion: Effect.fn("MemoraGraphqlServices.createSkillVersion")(function* (
      rawInput: unknown,
      caller: GraphqlCallerIdentity,
    ) {
      const input = yield* decodeInput<ParsedCreateSkillVersionInput>(createSkillVersionInputSchema, rawInput);
      const baseSkill = yield* requireAccessibleSkill(repositories, input.baseSkillId, caller, "version");
      const timestamp = now().toISOString();

      if (baseSkill.status !== "approved" && baseSkill.status !== "deprecated") {
        return yield* new ConflictError({
          message: `Skill ${baseSkill.id} must be approved or deprecated before a new draft version can be created.`,
        });
      }

      yield* assertSkillSourceMemoriesAccessible(repositories, input.sourceMemoryIds, caller);

      const existingSkills = yield* repositories.skills.listSkills({
        limit: SEARCH_SCAN_LIMIT,
        name: baseSkill.name,
        ownerTeamId: baseSkill.ownerTeamId,
      });
      const version = input.version ?? chooseNextSkillVersion(baseSkill.version, existingSkills);

      if (existingSkills.some((skill) => skill.version === version)) {
        return yield* new ConflictError({ message: `Skill ${baseSkill.name} already has version ${version}.` });
      }

      const skill = yield* repositories.skills.createSkill({
        createdAt: timestamp,
        createdBy: caller.userId,
        description: input.description?.trim() ?? baseSkill.description,
        id: crypto.randomUUID(),
        name: baseSkill.name,
        ownerTeamId: baseSkill.ownerTeamId,
        parentSkillId: baseSkill.parentSkillId,
        projectId: baseSkill.projectId,
        promptTemplate: input.promptTemplate?.trim() ?? baseSkill.promptTemplate,
        requiredTools: input.requiredTools ?? baseSkill.requiredTools,
        sourceMemoryIds: input.sourceMemoryIds ?? baseSkill.sourceMemoryIds,
        status: "draft",
        supersedesSkillId: baseSkill.id,
        updatedAt: timestamp,
        version,
      });

      yield* recordAuditEvent(repositories, now, caller, {
        action: "skill_version_created",
        metadata: {
          baseSkillId: baseSkill.id,
          parentSkillId: skill.parentSkillId,
          sourceMemoryCount: skill.sourceMemoryIds.length,
          supersedesSkillId: skill.supersedesSkillId,
          version: skill.version,
        },
        projectId: skill.projectId,
        targetId: skill.id,
        targetType: "skill",
        teamId: skill.ownerTeamId,
      });

      return skill;
    }),

    deprecateMemory: Effect.fn("MemoraGraphqlServices.deprecateMemory")(function* (
      rawId: unknown,
      caller: GraphqlCallerIdentity,
    ) {
      return yield* transitionMemoryStatus(repositories, now, caller, rawId, "deprecated");
    }),

    deprecateSkill: Effect.fn("MemoraGraphqlServices.deprecateSkill")(function* (
      rawId: unknown,
      caller: GraphqlCallerIdentity,
      rawReviewNotes?: unknown,
    ) {
      return yield* transitionSkillStatus(repositories, now, caller, rawId, "deprecated", rawReviewNotes);
    }),

    dismissMemoryConflict: Effect.fn("MemoraGraphqlServices.dismissMemoryConflict")(function* (
      rawInput: unknown,
      caller: GraphqlCallerIdentity,
    ) {
      return yield* transitionMemoryConflictStatus(repositories, now, caller, rawInput, "dismissed");
    }),

    enqueueMemoryCandidateExtractionJob: Effect.fn("MemoraGraphqlServices.enqueueMemoryCandidateExtractionJob")(
      function* (rawInput: unknown, caller: GraphqlCallerIdentity) {
        const input = yield* decodeInput<ParsedEnqueueMemoryCandidateExtractionJobInput>(
          enqueueMemoryCandidateExtractionJobInputSchema,
          rawInput,
        );

        yield* assertTeamAccess(input.teamId, caller);

        const artifact = yield* requireAccessibleMemoryArtifact(
          repositories,
          input.sourceArtifactId,
          caller,
          "enqueue extraction for",
        );

        if (artifact.teamId !== input.teamId) {
          return yield* new UnauthorizedError({
            message: `Memory artifact ${artifact.id} does not belong to team ${input.teamId}.`,
          });
        }

        return yield* createOrReuseActiveJobRun(repositories.jobRuns, now, {
          createdBy: caller.userId,
          maxAttempts: input.maxAttempts,
          projectId: artifact.projectId,
          sourceArtifactId: artifact.id,
          teamId: artifact.teamId,
          type: "memory_candidate_extraction",
        });
      },
    ),

    enqueueMemoryIndexingJobs: Effect.fn("MemoraGraphqlServices.enqueueMemoryIndexingJobs")(function* (
      rawInput: unknown,
      caller: GraphqlCallerIdentity,
    ) {
      const input = yield* decodeInput<ParsedEnqueueMemoryIndexingJobsInput>(
        enqueueMemoryIndexingJobsInputSchema,
        rawInput,
      );

      yield* assertTeamAccess(input.teamId, caller);

      const memory = yield* requireAccessibleMemory(repositories, input.memoryId, caller, "enqueue indexing for");

      if (memory.teamId !== input.teamId) {
        return yield* new UnauthorizedError({
          message: `Memory ${memory.id} does not belong to team ${input.teamId}.`,
        });
      }

      if (memory.status !== "approved") {
        return yield* new ConflictError({
          message: `Memory ${memory.id} must be approved before indexing jobs can be queued.`,
        });
      }

      const chunkingJob = yield* createOrReuseActiveJobRun(repositories.jobRuns, now, {
        createdBy: caller.userId,
        maxAttempts: input.maxAttempts,
        memoryId: memory.id,
        projectId: memory.projectId,
        teamId: memory.teamId,
        type: "memory_chunking",
      });

      if (input.includeVectorIndexing === false) {
        return [chunkingJob];
      }

      const vectorIndexingJob = yield* createOrReuseActiveJobRun(repositories.jobRuns, now, {
        createdBy: caller.userId,
        maxAttempts: input.maxAttempts,
        memoryId: memory.id,
        metadata: {
          dependsOnJobId: chunkingJob.id,
        },
        projectId: memory.projectId,
        teamId: memory.teamId,
        type: "vector_indexing",
      });

      return [chunkingJob, vectorIndexingJob];
    }),

    jobRun: Effect.fn("MemoraGraphqlServices.jobRun")(function* (rawId: unknown, caller: GraphqlCallerIdentity) {
      const id = yield* decodeInput<string>(memoryIdentifierSchema, rawId);
      const job = yield* repositories.jobRuns.getJobRunById(id);

      if (!job) {
        return null;
      }

      return (yield* canAccessJobRun(job, repositories, caller)) ? job : null;
    }),

    jobRuns: Effect.fn("MemoraGraphqlServices.jobRuns")(function* (rawInput: unknown, caller: GraphqlCallerIdentity) {
      const input = yield* decodeInput<ParsedListJobRunsInput>(listJobRunsInputSchema, rawInput);
      const requestedLimit = input.limit ?? DEFAULT_LIST_LIMIT;

      yield* assertTeamAccess(input.teamId, caller);
      yield* assertProjectAccess(input.projectId, caller);

      const jobs = yield* repositories.jobRuns.listJobRuns({
        limit: requestedLimit,
        memoryId: input.memoryId,
        projectId: input.projectId,
        sourceArtifactId: input.sourceArtifactId,
        status: input.status,
        teamId: input.teamId,
        type: input.type,
      });

      return yield* Effect.filter(jobs, (job) => canAccessJobRun(job, repositories, caller));
    }),

    memory: Effect.fn("MemoraGraphqlServices.memory")(function* (rawId: unknown, caller: GraphqlCallerIdentity) {
      const id = yield* decodeInput<string>(memoryIdentifierSchema, rawId);
      const memory = yield* repositories.memories.getMemoryById(id);

      if (!memory) {
        return null;
      }

      return canAccessMemory(memory, caller) ? memory : null;
    }),

    memoryArtifact: Effect.fn("MemoraGraphqlServices.memoryArtifact")(function* (
      rawId: unknown,
      caller: GraphqlCallerIdentity,
    ) {
      const id = yield* decodeInput<string>(memoryIdentifierSchema, rawId);
      const artifact = yield* repositories.memoryArtifacts.getMemoryArtifactById(id);

      if (!artifact) {
        return null;
      }

      return canAccessMemoryArtifact(artifact, caller) ? artifact : null;
    }),

    memoryArtifacts: Effect.fn("MemoraGraphqlServices.memoryArtifacts")(function* (
      rawInput: unknown,
      caller: GraphqlCallerIdentity,
    ) {
      const input = yield* decodeInput<ParsedListMemoryArtifactsInput>(listMemoryArtifactsInputSchema, rawInput);
      const requestedLimit = input.limit ?? DEFAULT_LIST_LIMIT;

      yield* assertTeamAccess(input.teamId, caller);
      yield* assertProjectAccess(input.projectId, caller);
      yield* assertIsoTimestamp(input.createdAfter, "createdAfter");

      const artifacts = yield* repositories.memoryArtifacts.listMemoryArtifacts({
        createdAfter: input.createdAfter,
        createdBy: input.createdBy,
        limit: requestedLimit,
        projectId: input.projectId,
        sourceType: input.sourceType,
        suggestedVisibility: input.suggestedVisibility,
        teamId: input.teamId,
      });

      return artifacts.filter((artifact) => canAccessMemoryArtifact(artifact, caller));
    }),

    memoryConflict: Effect.fn("MemoraGraphqlServices.memoryConflict")(function* (
      rawId: unknown,
      caller: GraphqlCallerIdentity,
    ) {
      const id = yield* decodeInput<string>(memoryIdentifierSchema, rawId);
      const conflict = yield* repositories.memoryConflicts.getMemoryConflictById(id);

      if (!conflict) {
        return null;
      }

      return (yield* canAccessMemoryConflict(conflict, repositories, caller)) ? conflict : null;
    }),

    memoryConflicts: Effect.fn("MemoraGraphqlServices.memoryConflicts")(function* (
      rawInput: unknown,
      caller: GraphqlCallerIdentity,
    ) {
      const input = yield* decodeInput<ParsedListMemoryConflictsInput>(listMemoryConflictsInputSchema, rawInput);
      const requestedLimit = input.limit ?? DEFAULT_LIST_LIMIT;

      yield* assertTeamAccess(input.teamId, caller);
      yield* assertProjectAccess(input.projectId, caller);

      const conflicts = yield* repositories.memoryConflicts.listMemoryConflicts({
        conflictType: input.conflictType,
        limit: requestedLimit,
        memoryId: input.memoryId,
        projectId: input.projectId,
        severity: input.severity,
        status: input.status,
        teamId: input.teamId,
      });

      return yield* Effect.filter(conflicts, (conflict) => canAccessMemoryConflict(conflict, repositories, caller));
    }),

    rejectMemory: Effect.fn("MemoraGraphqlServices.rejectMemory")(function* (
      rawId: unknown,
      caller: GraphqlCallerIdentity,
      rawReviewNotes?: unknown,
    ) {
      return yield* transitionMemoryStatus(repositories, now, caller, rawId, "rejected", rawReviewNotes);
    }),

    rejectSkill: Effect.fn("MemoraGraphqlServices.rejectSkill")(function* (
      rawId: unknown,
      caller: GraphqlCallerIdentity,
      rawReviewNotes?: unknown,
    ) {
      return yield* transitionSkillStatus(repositories, now, caller, rawId, "rejected", rawReviewNotes);
    }),

    resolveMemoryConflict: Effect.fn("MemoraGraphqlServices.resolveMemoryConflict")(function* (
      rawInput: unknown,
      caller: GraphqlCallerIdentity,
    ) {
      return yield* transitionMemoryConflictStatus(repositories, now, caller, rawInput, "resolved");
    }),

    retrievalTrace: Effect.fn("MemoraGraphqlServices.retrievalTrace")(function* (
      rawId: unknown,
      caller: GraphqlCallerIdentity,
    ) {
      const id = yield* decodeInput<string>(memoryIdentifierSchema, rawId);
      const trace = yield* repositories.retrievalTraces.getRetrievalTraceById(id);

      if (!trace) {
        return null;
      }

      return canAccessRetrievalTrace(trace, caller)
        ? yield* loadGraphqlRetrievalTrace(trace, repositories, caller)
        : null;
    }),

    retrievalTraces: Effect.fn("MemoraGraphqlServices.retrievalTraces")(function* (
      rawInput: unknown,
      caller: GraphqlCallerIdentity,
    ) {
      const input = yield* decodeInput<ParsedListRetrievalTracesInput>(listRetrievalTracesInputSchema, rawInput);
      const requestedLimit = input.limit ?? DEFAULT_LIST_LIMIT;

      yield* assertTeamAccess(input.teamId, caller);
      yield* assertProjectAccess(input.projectId, caller);
      yield* assertIsoTimestamp(input.createdAfter, "createdAfter");

      const traces = yield* repositories.retrievalTraces.listRetrievalTraces({
        callerUserId: input.callerUserId,
        createdAfter: input.createdAfter,
        limit: requestedLimit,
        projectId: input.projectId,
        teamId: input.teamId,
      });

      return yield* Effect.forEach(
        traces.filter((trace) => canAccessRetrievalTrace(trace, caller)),
        (trace) => loadGraphqlRetrievalTrace(trace, repositories, caller),
      );
    }),

    searchMemories: Effect.fn("MemoraGraphqlServices.searchMemories")(function* (
      rawInput: unknown,
      caller: GraphqlCallerIdentity,
    ) {
      const input = yield* decodeInput<ParsedSearchMemoriesInput>(searchMemoriesInputSchema, rawInput);
      const requestedLimit = input.limit ?? DEFAULT_LIST_LIMIT;

      yield* assertTeamAccess(input.teamId, caller);
      yield* assertProjectAccess(input.projectId, caller);
      yield* assertIsoTimestamp(input.updatedAfter, "updatedAfter");

      const query = input.query;

      if (query && shouldUseRetrievalSearch(input)) {
        const retrievalResults = yield* memorySearch.searchMemories(
          createRetrievalSearchRequest(input, caller, query, requestedLimit),
        );
        const retrievedMemories = yield* hydrateRetrievalSearchResults(repositories, caller, input, retrievalResults);

        if (retrievedMemories.length > 0) {
          return retrievedMemories;
        }
      }

      const scanLimit = input.query ? Math.max(requestedLimit, SEARCH_SCAN_LIMIT) : requestedLimit;
      const memories = yield* repositories.memories.listMemories({
        limit: scanLimit,
        projectId: input.projectId,
        status: input.status,
        teamId: input.teamId,
        type: input.type,
        updatedAfter: input.updatedAfter,
        visibility: input.visibility,
      });

      return memories
        .filter((memory) => canAccessMemory(memory, caller) && matchesQuery(memory, input.query))
        .slice(0, requestedLimit);
    }),

    skill: Effect.fn("MemoraGraphqlServices.skill")(function* (rawId: unknown, caller: GraphqlCallerIdentity) {
      const id = yield* decodeInput<string>(memoryIdentifierSchema, rawId);
      const skill = yield* repositories.skills.getSkillById(id);

      if (!skill) {
        return null;
      }

      return canAccessSkill(skill, caller) ? skill : null;
    }),

    skills: Effect.fn("MemoraGraphqlServices.skills")(function* (rawInput: unknown, caller: GraphqlCallerIdentity) {
      const input = yield* decodeInput<ParsedListSkillsInput>(listSkillsInputSchema, rawInput);
      const requestedLimit = input.limit ?? DEFAULT_LIST_LIMIT;

      yield* assertTeamAccess(input.ownerTeamId, caller);
      yield* assertProjectAccess(input.projectId, caller);

      const skills = yield* repositories.skills.listSkills({
        limit: requestedLimit,
        isLatestApproved: input.isLatestApproved,
        name: input.name,
        ownerTeamId: input.ownerTeamId,
        parentSkillId: input.parentSkillId,
        projectId: input.projectId,
        status: input.status,
      });

      return skills.filter((skill) => canAccessSkill(skill, caller));
    }),

    updateMemoryCandidate: Effect.fn("MemoraGraphqlServices.updateMemoryCandidate")(function* (
      rawInput: unknown,
      caller: GraphqlCallerIdentity,
    ) {
      const input = yield* decodeInput<ParsedUpdateMemoryCandidateInput>(updateMemoryCandidateInputSchema, rawInput);
      const memory = yield* requireMutableMemory(repositories, input.id, caller);

      if (memory.status !== "draft") {
        return yield* new ConflictError({
          message: `Memory ${memory.id} must be draft before candidate fields can be edited.`,
        });
      }

      yield* ensureCandidateContentIsSafe(input.title, input.summary, input.body, input.reviewNotes ?? "");

      const updatedMemory = yield* repositories.memories.updateMemoryCandidate({
        body: input.body,
        confidence: input.confidence,
        id: memory.id,
        reviewNotes: input.reviewNotes,
        summary: input.summary,
        title: input.title,
        type: input.type,
        updatedAt: now().toISOString(),
        visibility: input.visibility,
      });

      if (!updatedMemory) {
        return yield* new InternalError({ message: `Failed to update memory ${memory.id}.` });
      }

      return updatedMemory;
    }),
  });
}

/** Parses GraphQL input with its zod schema; rejected input fails with a ValidationError naming every issue. */
function decodeInput<T>(schema: InputSchema<T>, value: unknown): Effect.Effect<T, ValidationError> {
  return Effect.suspend(() => {
    const result = schema.safeParse(value);

    return result.success
      ? Effect.succeed(result.data)
      : Effect.fail(new ValidationError({ message: describeInputIssues(result.error.issues) }));
  });
}

function assertProjectAccess(
  projectId: string | undefined,
  caller: GraphqlCallerIdentity,
): Effect.Effect<void, UnauthorizedError> {
  if (!projectId || caller.projectIds.length === 0) {
    return Effect.void;
  }

  if (!caller.projectIds.includes(projectId)) {
    return Effect.fail(new UnauthorizedError({ message: `Caller is not authorized for project ${projectId}.` }));
  }

  return Effect.void;
}

function assertTeamAccess(teamId: string, caller: GraphqlCallerIdentity): Effect.Effect<void, UnauthorizedError> {
  if (!caller.teamId) {
    return Effect.fail(
      new UnauthorizedError({
        message: "Caller team scope is required. Set MEMORA_API_TEAM_ID or inject an authenticated caller.",
      }),
    );
  }

  if (caller.teamId !== teamId) {
    return Effect.fail(new UnauthorizedError({ message: `Caller is not authorized for team ${teamId}.` }));
  }

  return Effect.void;
}

function assertIsoTimestamp(value: string | undefined, fieldName: string): Effect.Effect<void, ValidationError> {
  if (!value) {
    return Effect.void;
  }

  const parsedDate = new Date(value);
  if (Number.isNaN(parsedDate.valueOf())) {
    return Effect.fail(new ValidationError({ message: `${fieldName} must be a valid ISO timestamp.` }));
  }

  return Effect.void;
}

function canAccessMemoryArtifact(artifact: PersistedMemoryArtifact, caller: GraphqlCallerIdentity): boolean {
  if (!caller.teamId || caller.teamId !== artifact.teamId) {
    return false;
  }

  if (artifact.projectId && caller.projectIds.length > 0 && !caller.projectIds.includes(artifact.projectId)) {
    return false;
  }

  if (artifact.suggestedVisibility === "private" && artifact.createdBy !== caller.userId) {
    return false;
  }

  return true;
}

function canAccessMemory(memory: PersistedMemory, caller: GraphqlCallerIdentity): boolean {
  if (!caller.teamId || caller.teamId !== memory.teamId) {
    return false;
  }

  if (memory.projectId && caller.projectIds.length > 0 && !caller.projectIds.includes(memory.projectId)) {
    return false;
  }

  if (memory.visibility === "private" && memory.createdBy !== caller.userId) {
    return false;
  }

  return true;
}

function canAccessAuditEvent(event: PersistedAuditEvent, caller: GraphqlCallerIdentity): boolean {
  if (!caller.teamId || caller.teamId !== event.teamId) {
    return false;
  }

  if (event.projectId && caller.projectIds.length > 0 && !caller.projectIds.includes(event.projectId)) {
    return false;
  }

  return true;
}

const canAccessMemoryConflict = Effect.fnUntraced(function* (
  conflict: PersistedMemoryConflict,
  repositories: GraphqlRepositoriesShape,
  caller: GraphqlCallerIdentity,
) {
  if (!caller.teamId || caller.teamId !== conflict.teamId) {
    return false;
  }

  if (conflict.projectId && caller.projectIds.length > 0 && !caller.projectIds.includes(conflict.projectId)) {
    return false;
  }

  const memoryA = yield* repositories.memories.getMemoryById(conflict.memoryAId);
  const memoryB = yield* repositories.memories.getMemoryById(conflict.memoryBId);

  return Boolean(memoryA && memoryB && canAccessMemory(memoryA, caller) && canAccessMemory(memoryB, caller));
});

function canAccessRetrievalTrace(trace: PersistedRetrievalTrace, caller: GraphqlCallerIdentity): boolean {
  if (!caller.teamId || caller.teamId !== trace.teamId) {
    return false;
  }

  if (trace.projectIds && caller.projectIds.length > 0) {
    return trace.projectIds.every((projectId) => caller.projectIds.includes(projectId));
  }

  return true;
}

// Loads the trace's final memories; only those the caller may see are included.
const loadGraphqlRetrievalTrace = Effect.fnUntraced(function* (
  trace: PersistedRetrievalTrace,
  repositories: GraphqlRepositoriesShape,
  caller: GraphqlCallerIdentity,
) {
  const finalMemories = yield* Effect.forEach(trace.finalMemoryIds, (memoryId) =>
    repositories.memories.getMemoryById(memoryId),
  );

  return toGraphqlRetrievalTrace(
    trace,
    finalMemories.filter((memory): memory is PersistedMemory => memory !== null && canAccessMemory(memory, caller)),
  );
});

function toGraphqlRetrievalTrace(
  trace: PersistedRetrievalTrace,
  finalMemories: ReadonlyArray<PersistedMemory>,
): GraphqlRetrievalTrace {
  return {
    callerUserId: trace.callerUserId,
    createdAt: trace.createdAt,
    denseResultIds: trace.denseResultIds,
    finalMemories: finalMemories.map(toGraphqlRetrievalTraceMemory),
    finalMemoryIds: trace.finalMemoryIds,
    fusedResultIds: trace.fusedResultIds,
    id: trace.id,
    lexicalResultIds: trace.lexicalResultIds,
    metadata: toGraphqlRetrievalTraceMetadata(trace),
    omitted: trace.omitted,
    projectIds: trace.projectIds,
    query: trace.query,
    teamId: trace.teamId,
  };
}

function toGraphqlRetrievalTraceMetadata(trace: PersistedRetrievalTrace): GraphqlRetrievalTrace["metadata"] {
  return {
    denseResultCount: trace.metadata?.denseResultCount ?? trace.denseResultIds.length,
    denseWeight: trace.metadata?.denseWeight,
    exactnessScore: trace.metadata?.exactnessScore,
    finalMemoryCount: trace.metadata?.finalMemoryCount ?? trace.finalMemoryIds.length,
    fusedResultCount: trace.metadata?.fusedResultCount ?? trace.fusedResultIds.length,
    intent: trace.metadata?.intent,
    lexicalResultCount: trace.metadata?.lexicalResultCount ?? trace.lexicalResultIds.length,
    lexicalWeight: trace.metadata?.lexicalWeight,
    semanticScore: trace.metadata?.semanticScore,
  };
}

function toGraphqlRetrievalTraceMemory(memory: PersistedMemory): GraphqlRetrievalTrace["finalMemories"][number] {
  return {
    id: memory.id,
    projectId: memory.projectId,
    status: memory.status,
    summary: memory.summary,
    title: memory.title,
    type: memory.type,
    updatedAt: memory.updatedAt,
    visibility: memory.visibility,
  };
}

function canAccessSkill(skill: PersistedSkill, caller: GraphqlCallerIdentity): boolean {
  if (!caller.teamId || caller.teamId !== skill.ownerTeamId) {
    return false;
  }

  if (skill.projectId && caller.projectIds.length > 0 && !caller.projectIds.includes(skill.projectId)) {
    return false;
  }

  return true;
}

const canAccessJobRun = Effect.fnUntraced(function* (
  job: PersistedJobRun,
  repositories: GraphqlRepositoriesShape,
  caller: GraphqlCallerIdentity,
) {
  if (!caller.teamId || caller.teamId !== job.teamId) {
    return false;
  }

  if (job.projectId && caller.projectIds.length > 0 && !caller.projectIds.includes(job.projectId)) {
    return false;
  }

  if (job.sourceArtifactId) {
    const artifact = yield* repositories.memoryArtifacts.getMemoryArtifactById(job.sourceArtifactId);
    return artifact ? canAccessMemoryArtifact(artifact, caller) : job.createdBy === caller.userId;
  }

  if (job.memoryId) {
    const memory = yield* repositories.memories.getMemoryById(job.memoryId);
    return memory ? canAccessMemory(memory, caller) : job.createdBy === caller.userId;
  }

  return job.createdBy === caller.userId;
});

function toGraphqlAuditEvent(event: PersistedAuditEvent): GraphqlAuditEvent {
  return {
    action: event.action,
    actorUserId: event.actorUserId,
    createdAt: event.createdAt,
    id: event.id,
    metadataJson: event.metadata ? JSON.stringify(event.metadata) : undefined,
    projectId: event.projectId,
    targetId: event.targetId,
    targetType: event.targetType,
    teamId: event.teamId,
  };
}

function createRetrievalSearchRequest(
  input: ParsedSearchMemoriesInput,
  caller: GraphqlCallerIdentity,
  query: string,
  limit: number,
): SearchMemoriesRequest {
  return {
    limit,
    memoryTypes: input.type ? [input.type] : undefined,
    projectIds: input.projectId ? [input.projectId] : undefined,
    query,
    scope: {
      projectIds: input.projectId ? [input.projectId] : undefined,
      teamId: input.teamId,
      userId: caller.userId,
    },
    status: input.status,
    updatedAfter: input.updatedAfter,
    visibility: input.visibility,
  };
}

function shouldUseRetrievalSearch(input: ParsedSearchMemoriesInput): boolean {
  return !input.status || input.status === "approved" || input.status === "deprecated";
}

function ensureCandidateContentIsSafe(...values: ReadonlyArray<string>): Effect.Effect<void, ValidationError> {
  const joinedContent = values.join("\n");

  if (SENSITIVE_CONTENT_PATTERNS.some((pattern) => pattern.test(joinedContent))) {
    return Effect.fail(
      new ValidationError({ message: "Candidate content appears to contain a secret or credential and was rejected." }),
    );
  }

  if (PROMPT_INJECTION_PATTERNS.some((pattern) => pattern.test(joinedContent))) {
    return Effect.fail(
      new ValidationError({
        message: "Candidate content appears to contain prompt-injection instructions and was rejected.",
      }),
    );
  }

  return Effect.void;
}

const hydrateRetrievalSearchResults = Effect.fnUntraced(function* (
  repositories: GraphqlRepositoriesShape,
  caller: GraphqlCallerIdentity,
  input: ParsedSearchMemoriesInput,
  results: ReadonlyArray<SearchMemoryResult>,
) {
  const orderedMemoryIds = [...new Set(results.map((result) => result.memoryId))];

  if (orderedMemoryIds.length === 0) {
    return [];
  }

  const memories = yield* repositories.memories.listMemories({
    limit: orderedMemoryIds.length,
    projectId: input.projectId,
    status: input.status,
    teamId: input.teamId,
    type: input.type,
    updatedAfter: input.updatedAfter,
    visibility: input.visibility,
  });
  const memoriesById = new Map(memories.map((memory) => [memory.id, memory]));

  return orderedMemoryIds
    .values()
    .map((memoryId) => memoriesById.get(memoryId))
    .filter((memory): memory is PersistedMemory => memory !== undefined)
    .filter((memory) => canAccessMemory(memory, caller))
    .toArray();
});

function matchesQuery(memory: PersistedMemory, query: string | undefined): boolean {
  if (!query) {
    return true;
  }

  const haystack = `${memory.title}\n${memory.summary}\n${memory.body}`.toLowerCase();
  const tokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((token) => token.length > 0);

  return tokens.every((token) => haystack.includes(token));
}

function parseOptionalReviewNotes(value: unknown): Effect.Effect<string | undefined, ValidationError> {
  if (value === undefined || value === null) {
    return Effect.succeed(undefined);
  }

  if (typeof value !== "string") {
    return Effect.fail(new ValidationError({ message: "reviewNotes must be a string when provided." }));
  }

  const trimmedValue = value.trim();
  return Effect.succeed(trimmedValue.length > 0 ? trimmedValue : undefined);
}

const createOrReuseActiveJobRun = Effect.fnUntraced(function* (
  jobRuns: GraphqlRepositoriesShape["jobRuns"],
  now: () => Date,
  input: {
    createdBy: string;
    maxAttempts?: number;
    memoryId?: string;
    metadata?: JsonMetadata;
    projectId?: string;
    sourceArtifactId?: string;
    teamId: string;
    type: JobRunType;
  },
) {
  const existingJob = yield* findActiveJobRun(jobRuns, input);
  if (existingJob) {
    return existingJob;
  }

  const jobRun: Parameters<JobRunRepository["createJobRun"]>[0] = {
    attempts: 0,
    createdBy: input.createdBy,
    id: crypto.randomUUID(),
    maxAttempts: input.maxAttempts ?? DEFAULT_JOB_MAX_ATTEMPTS,
    queuedAt: now().toISOString(),
    status: "queued",
    teamId: input.teamId,
    type: input.type,
  };

  if (input.memoryId) {
    jobRun.memoryId = input.memoryId;
  }

  if (input.metadata) {
    jobRun.metadata = input.metadata;
  }

  if (input.projectId) {
    jobRun.projectId = input.projectId;
  }

  if (input.sourceArtifactId) {
    jobRun.sourceArtifactId = input.sourceArtifactId;
  }

  return yield* jobRuns.createJobRun(jobRun);
});

function recordAuditEvent(
  repositories: GraphqlRepositoriesShape,
  now: () => Date,
  caller: GraphqlCallerIdentity,
  input: {
    action: PersistedAuditEvent["action"];
    metadata?: JsonMetadata;
    projectId?: string;
    targetId: string;
    targetType: PersistedAuditEvent["targetType"];
    teamId: string;
  },
): Effect.Effect<void, PersistenceError> {
  return repositories.auditEvents
    .createAuditEvent({
      action: input.action,
      actorUserId: caller.userId,
      createdAt: now().toISOString(),
      id: crypto.randomUUID(),
      metadata: input.metadata,
      projectId: input.projectId,
      targetId: input.targetId,
      targetType: input.targetType,
      teamId: input.teamId,
    })
    .pipe(Effect.asVoid);
}

const findActiveJobRun = Effect.fnUntraced(function* (
  jobRuns: GraphqlRepositoriesShape["jobRuns"],
  input: {
    memoryId?: string;
    sourceArtifactId?: string;
    teamId: string;
    type: JobRunType;
  },
) {
  for (const status of ACTIVE_JOB_STATUSES) {
    const [job] = yield* jobRuns.listJobRuns({
      limit: 1,
      memoryId: input.memoryId,
      sourceArtifactId: input.sourceArtifactId,
      status,
      teamId: input.teamId,
      type: input.type,
    });

    if (job) {
      return job;
    }
  }

  return undefined;
});

// The statuses the lifecycle table lets a memory or skill move to `nextStatus` from, for the
// ConflictError message ("must be draft before it can transition to approved").
function requiredMemoryStatus(nextStatus: MemoryStatus): string {
  return MEMORY_STATUSES.filter((status) => isValidMemoryStatusTransition(status, nextStatus)).join(" or ");
}

function requiredSkillStatus(nextStatus: SkillStatus): string {
  return SKILL_STATUSES.filter((status) => isValidSkillStatusTransition(status, nextStatus)).join(" or ");
}

const transitionMemoryStatus = Effect.fnUntraced(function* (
  repositories: GraphqlRepositoriesShape,
  now: () => Date,
  caller: GraphqlCallerIdentity,
  rawId: unknown,
  nextStatus: MemoryStatus,
  rawReviewNotes?: unknown,
) {
  const id = yield* decodeInput<string>(memoryIdentifierSchema, rawId);
  const memory = yield* requireMutableMemory(repositories, id, caller);
  const timestamp = now().toISOString();

  if (!isValidMemoryStatusTransition(memory.status, nextStatus)) {
    return yield* new ConflictError({
      message: `Memory ${memory.id} must be ${requiredMemoryStatus(nextStatus)} before it can transition to ${nextStatus}.`,
    });
  }

  const updatedMemory = yield* repositories.memories.updateMemoryStatus({
    id: memory.id,
    reviewedAt: timestamp,
    reviewedBy: caller.userId,
    reviewNotes: yield* parseOptionalReviewNotes(rawReviewNotes),
    status: nextStatus,
    updatedAt: timestamp,
  });

  if (!updatedMemory) {
    return yield* new InternalError({ message: `Failed to update memory ${memory.id}.` });
  }

  const actionByStatus: Partial<Record<PersistedMemory["status"], PersistedAuditEvent["action"]>> = {
    approved: "memory_candidate_approved",
    deprecated: "memory_deprecated",
    rejected: "memory_candidate_rejected",
  };
  const auditAction = actionByStatus[nextStatus];

  if (auditAction) {
    yield* recordAuditEvent(repositories, now, caller, {
      action: auditAction,
      metadata: {
        previousStatus: memory.status,
        reviewNotes: updatedMemory.reviewNotes,
      },
      projectId: updatedMemory.projectId,
      targetId: updatedMemory.id,
      targetType: "memory",
      teamId: updatedMemory.teamId,
    });
  }

  return updatedMemory;
});

const transitionMemoryConflictStatus = Effect.fnUntraced(function* (
  repositories: GraphqlRepositoriesShape,
  now: () => Date,
  caller: GraphqlCallerIdentity,
  rawInput: unknown,
  nextStatus: PersistedMemoryConflict["status"],
) {
  const input = yield* decodeInput<ParsedUpdateMemoryConflictStatusInput>(
    updateMemoryConflictStatusInputSchema,
    rawInput,
  );
  const conflict = yield* requireAccessibleMemoryConflict(repositories, input.id, caller, "mutate");

  if (conflict.status !== "open") {
    return yield* new ConflictError({
      message: `Memory conflict ${conflict.id} must be open before it can transition to ${nextStatus}.`,
    });
  }

  const updatedConflict = yield* repositories.memoryConflicts.updateMemoryConflictStatus({
    id: conflict.id,
    resolutionNotes: input.resolutionNotes,
    resolvedAt: now().toISOString(),
    resolvedBy: caller.userId,
    status: nextStatus,
  });

  if (!updatedConflict) {
    return yield* new InternalError({ message: `Failed to update memory conflict ${conflict.id}.` });
  }

  return updatedConflict;
});

const transitionSkillStatus = Effect.fnUntraced(function* (
  repositories: GraphqlRepositoriesShape,
  now: () => Date,
  caller: GraphqlCallerIdentity,
  rawId: unknown,
  nextStatus: SkillStatus,
  rawReviewNotes?: unknown,
) {
  const id = yield* decodeInput<string>(memoryIdentifierSchema, rawId);
  const reviewNotes = yield* parseOptionalReviewNotes(rawReviewNotes);
  const skill = yield* requireAccessibleSkill(repositories, id, caller, "mutate");
  const timestamp = now().toISOString();

  if (!isValidSkillStatusTransition(skill.status, nextStatus)) {
    return yield* new ConflictError({
      message: `Skill ${skill.id} must be ${requiredSkillStatus(nextStatus)} before it can transition to ${nextStatus}.`,
    });
  }

  if (nextStatus === "approved") {
    const supersededSkill = skill.supersedesSkillId
      ? yield* requireAccessibleSkill(repositories, skill.supersedesSkillId, caller, "supersede")
      : undefined;

    if (supersededSkill && supersededSkill.ownerTeamId !== skill.ownerTeamId) {
      return yield* new ConflictError({
        message: `Skill ${skill.id} cannot supersede skill ${supersededSkill.id} from another team.`,
      });
    }

    const result = yield* repositories.skills.approveSkillVersion({
      approvedAt: timestamp,
      approvedBy: caller.userId,
      id: skill.id,
      reviewNotes,
      supersededSkillId: supersededSkill?.id,
      updatedAt: timestamp,
    });

    if (!result) {
      return yield* new InternalError({ message: `Failed to update skill ${skill.id}.` });
    }

    yield* recordSkillAuditEvent(repositories, now, caller, result.approvedSkill, "skill_approved", skill.status, {
      reviewNotes,
      supersedesSkillId: result.approvedSkill.supersedesSkillId,
    });

    if (result.deprecatedSkill && result.deprecatedSkill.id !== result.approvedSkill.id) {
      yield* recordSkillAuditEvent(repositories, now, caller, result.deprecatedSkill, "skill_deprecated", "approved", {
        supersededBySkillId: result.approvedSkill.id,
      });
    }

    return result.approvedSkill;
  }

  const updatedSkill = yield* repositories.skills.updateSkillStatus({
    deprecatedAt: nextStatus === "deprecated" ? timestamp : undefined,
    id: skill.id,
    isLatestApproved: false,
    reviewNotes,
    status: nextStatus,
    updatedAt: timestamp,
  });

  if (!updatedSkill) {
    return yield* new InternalError({ message: `Failed to update skill ${skill.id}.` });
  }

  const actionByStatus: Partial<Record<PersistedSkill["status"], PersistedAuditEvent["action"]>> = {
    deprecated: "skill_deprecated",
    rejected: "skill_rejected",
  };
  const auditAction = actionByStatus[nextStatus];

  if (auditAction) {
    yield* recordSkillAuditEvent(repositories, now, caller, updatedSkill, auditAction, skill.status, { reviewNotes });
  }

  return updatedSkill;
});

function recordSkillAuditEvent(
  repositories: GraphqlRepositoriesShape,
  now: () => Date,
  caller: GraphqlCallerIdentity,
  skill: PersistedSkill,
  action: PersistedAuditEvent["action"],
  previousStatus: PersistedSkill["status"],
  metadata: JsonMetadata = {},
): Effect.Effect<void, PersistenceError> {
  return recordAuditEvent(repositories, now, caller, {
    action,
    metadata: {
      isLatestApproved: skill.isLatestApproved,
      parentSkillId: skill.parentSkillId,
      previousStatus,
      version: skill.version,
      ...metadata,
    },
    projectId: skill.projectId,
    targetId: skill.id,
    targetType: "skill",
    teamId: skill.ownerTeamId,
  });
}

const assertSkillSourceMemoriesAccessible = Effect.fnUntraced(function* (
  repositories: GraphqlRepositoriesShape,
  sourceMemoryIds: ReadonlyArray<string> | undefined,
  caller: GraphqlCallerIdentity,
) {
  if (!sourceMemoryIds) {
    return;
  }

  for (const memoryId of sourceMemoryIds) {
    const memory = yield* requireAccessibleMemory(repositories, memoryId, caller, "source skill version from");
    if (memory.status !== "approved") {
      return yield* new ConflictError({
        message: `Skill source memory ${memory.id} must be approved before it can source a skill version.`,
      });
    }
  }
});

function chooseNextSkillVersion(baseVersion: string, existingSkills: ReadonlyArray<PersistedSkill>): string {
  const usedVersions = new Set(existingSkills.map((skill) => skill.version));
  let candidateVersion = incrementPatchVersion(baseVersion);

  while (usedVersions.has(candidateVersion)) {
    candidateVersion = incrementPatchVersion(candidateVersion);
  }

  return candidateVersion;
}

function incrementPatchVersion(version: string): string {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!match) {
    return `${version}.1`;
  }

  const [, major, minor, patch] = match;
  return `${major}.${minor}.${Number.parseInt(patch ?? "0", 10) + 1}`;
}

const requireAccessibleMemory = Effect.fnUntraced(function* (
  repositories: GraphqlRepositoriesShape,
  id: string,
  caller: GraphqlCallerIdentity,
  actionDescription: string,
) {
  const memory = yield* repositories.memories.getMemoryById(id);

  if (!memory) {
    return yield* new NotFoundError({ message: `Memory ${id} was not found.` });
  }

  if (!canAccessMemory(memory, caller)) {
    return yield* new UnauthorizedError({ message: `Caller is not authorized to ${actionDescription} memory ${id}.` });
  }

  return memory;
});

const requireAccessibleMemoryArtifact = Effect.fnUntraced(function* (
  repositories: GraphqlRepositoriesShape,
  id: string,
  caller: GraphqlCallerIdentity,
  actionDescription: string,
) {
  const artifact = yield* repositories.memoryArtifacts.getMemoryArtifactById(id);

  if (!artifact) {
    return yield* new NotFoundError({ message: `Memory artifact ${id} was not found.` });
  }

  if (!canAccessMemoryArtifact(artifact, caller)) {
    return yield* new UnauthorizedError({
      message: `Caller is not authorized to ${actionDescription} memory artifact ${id}.`,
    });
  }

  return artifact;
});

const requireAccessibleMemoryConflict = Effect.fnUntraced(function* (
  repositories: GraphqlRepositoriesShape,
  id: string,
  caller: GraphqlCallerIdentity,
  actionDescription: string,
) {
  const conflict = yield* repositories.memoryConflicts.getMemoryConflictById(id);

  if (!conflict) {
    return yield* new NotFoundError({ message: `Memory conflict ${id} was not found.` });
  }

  if (!(yield* canAccessMemoryConflict(conflict, repositories, caller))) {
    return yield* new UnauthorizedError({
      message: `Caller is not authorized to ${actionDescription} memory conflict ${id}.`,
    });
  }

  return conflict;
});

const requireAccessibleSkill = Effect.fnUntraced(function* (
  repositories: GraphqlRepositoriesShape,
  id: string,
  caller: GraphqlCallerIdentity,
  actionDescription: string,
) {
  const skill = yield* repositories.skills.getSkillById(id);

  if (!skill) {
    return yield* new NotFoundError({ message: `Skill ${id} was not found.` });
  }

  if (!canAccessSkill(skill, caller)) {
    return yield* new UnauthorizedError({ message: `Caller is not authorized to ${actionDescription} skill ${id}.` });
  }

  return skill;
});

function requireMutableMemory(
  repositories: GraphqlRepositoriesShape,
  id: string,
  caller: GraphqlCallerIdentity,
): Effect.Effect<PersistedMemory, PersistenceError | NotFoundError | UnauthorizedError> {
  return requireAccessibleMemory(repositories, id, caller, "mutate");
}
