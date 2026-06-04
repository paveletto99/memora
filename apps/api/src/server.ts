import { createServer, type Server as HttpServer, type IncomingMessage, type ServerResponse } from "node:http";
import { getLogger, initializeLogger } from "@memora/core/logger";
import {
  type AuditEventRepository,
  createAuditEventRepository,
  createJobRunRepository,
  createMemoryArtifactRepository,
  createMemoryChunkRepository,
  createMemoryChunkVectorRepository,
  createMemoryConflictRepository,
  createMemoryRepository,
  createRetrievalTraceRepository,
  createSkillRepository,
  type JobRunRepository,
  type JobRunStatus,
  type JobRunType,
  type MemoryArtifactRepository,
  type MemoryChunkRepository,
  type MemoryChunkVectorRepository,
  type MemoryConflictRepository,
  type MemoryRepository,
  openSQLiteConnection,
  type PersistedAuditEvent,
  type PersistedJobRun,
  type PersistedMemory,
  type PersistedMemoryArtifact,
  type PersistedMemoryConflict,
  type PersistedRetrievalTrace,
  type PersistedSkill,
  type RetrievalTraceRepository,
  type SkillRepository,
  type SQLiteConnection,
} from "@memora/db";
import {
  createDefaultDenseEmbeddingProvider,
  createDenseRetriever,
  createHybridMemorySearchService,
  createLexicalRetriever,
  createQueryAnalyzer,
  createRankFusionEngine,
  createRetrievalWeightChooser,
  type DenseEmbeddingProvider,
  type DenseMemoryChunkVectorSearchRepository,
  type MemorySearchService,
  type SearchMemoriesRequest,
  type SearchMemoryResult,
} from "@memora/retrieval";
import {
  createMemoryArtifactInputSchema,
  createMemoryCandidateInputSchema,
  createSkillVersionInputSchema,
  enqueueMemoryCandidateExtractionJobInputSchema,
  enqueueMemoryIndexingJobsInputSchema,
  type GraphqlAuditEvent,
  type GraphqlCallerIdentity,
  type GraphqlJobRun,
  type GraphqlMemory,
  type GraphqlMemoryArtifact,
  type GraphqlMemoryConflict,
  type GraphqlRetrievalTrace,
  type GraphqlSkill,
  listAuditEventsInputSchema,
  listJobRunsInputSchema,
  listMemoryArtifactsInputSchema,
  listMemoryConflictsInputSchema,
  listRetrievalTracesInputSchema,
  listSkillsInputSchema,
  memoraGraphqlTypeDefs,
  memoryIdentifierSchema,
  searchMemoriesInputSchema,
  updateMemoryCandidateInputSchema,
  updateMemoryConflictStatusInputSchema,
} from "@memora/schemas/graphql";
import { buildSchema, type ExecutionResult, GraphQLError, type GraphQLSchema, graphql } from "graphql";

const DEFAULT_LIST_LIMIT = 50;
const DEFAULT_JOB_MAX_ATTEMPTS = 3;
const GRAPHQL_PATH = "/graphql";
const HEALTH_PATH = "/health";
const SEARCH_SCAN_LIMIT = 500;
const ACTIVE_JOB_STATUSES: readonly JobRunStatus[] = ["queued", "running"];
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
export const MEMORA_API_SERVICE_NAME = "memora-api";

const logger = getLogger(["api", "http"]);

const memoraGraphqlSchema = buildSchema(memoraGraphqlTypeDefs);

type ApiRepositories = {
  auditEvents: AuditEventRepository;
  jobRuns: JobRunRepository;
  memoryArtifacts: MemoryArtifactRepository;
  memoryChunks: MemoryChunkRepository;
  memoryChunkVectors?: MemoryChunkVectorRepository;
  memoryConflicts: MemoryConflictRepository;
  memories: MemoryRepository;
  retrievalTraces: RetrievalTraceRepository;
  skills: SkillRepository;
};

type ApiRetrievalDependencies = {
  memorySearch?: MemorySearchService;
};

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
  requiredTools?: string[];
  sourceMemoryIds?: string[];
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

export type MemoraGraphqlErrorCode =
  | "ValidationError"
  | "UnauthorizedError"
  | "NotFoundError"
  | "ConflictError"
  | "InternalError";

export class MemoraGraphqlServiceError extends Error {
  constructor(
    public readonly code: MemoraGraphqlErrorCode,
    message: string,
  ) {
    super(message);
    this.name = code;
  }
}

export type GetCaller = (request: IncomingMessage) => GraphqlCallerIdentity | Promise<GraphqlCallerIdentity>;

export type MemoraGraphqlDependencies = {
  now?: () => Date;
  repositories: ApiRepositories;
  retrieval?: ApiRetrievalDependencies;
};

export type CreateMemoraGraphqlServerOptions = {
  databasePath?: string;
  embeddingProvider?: DenseEmbeddingProvider;
  enableVectorSearch?: boolean;
  getCaller?: GetCaller;
  now?: () => Date;
  repositories?: ApiRepositories;
  retrieval?: ApiRetrievalDependencies;
};

export type ExecuteMemoraGraphqlOperationInput = {
  caller: GraphqlCallerIdentity;
  operationName?: string;
  query: string;
  variables?: Record<string, unknown>;
};

export type CreatedMemoraGraphqlServer = {
  close(): Promise<void>;
  executeOperation(input: ExecuteMemoraGraphqlOperationInput): Promise<ExecutionResult>;
  listen(options?: { host?: string; port?: number }): Promise<{ host: string; port: number; url: string }>;
  server: HttpServer;
  services: MemoraGraphqlServices;
};

export type StartedMemoraGraphqlServer = CreatedMemoraGraphqlServer & {
  host: string;
  port: number;
  url: string;
};

export function resolveCallerFromEnvironment(environment: NodeJS.ProcessEnv = process.env): GraphqlCallerIdentity {
  const userId =
    normalizeOptionalString(environment.MEMORA_API_USER_ID) ??
    normalizeOptionalString(environment.MEMORA_USER_ID) ??
    "graphql-user";

  return {
    projectIds: parseCommaSeparatedList(environment.MEMORA_API_PROJECT_IDS ?? environment.MEMORA_PROJECT_IDS),
    teamId:
      normalizeOptionalString(environment.MEMORA_API_TEAM_ID) ?? normalizeOptionalString(environment.MEMORA_TEAM_ID),
    userId,
  };
}

export function createMemoraGraphqlServices(dependencies: MemoraGraphqlDependencies) {
  const now = dependencies.now ?? (() => new Date());
  const memorySearch = dependencies.retrieval?.memorySearch;

  return {
    approveMemory(rawId: unknown, caller: GraphqlCallerIdentity, rawReviewNotes?: unknown): GraphqlMemory {
      return transitionMemoryStatus(dependencies.repositories, now, caller, rawId, "draft", "approved", rawReviewNotes);
    },

    approveSkill(rawId: unknown, caller: GraphqlCallerIdentity, rawReviewNotes?: unknown): GraphqlSkill {
      return transitionSkillStatus(dependencies.repositories, now, caller, rawId, "draft", "approved", rawReviewNotes);
    },

    auditEvents(rawInput: unknown, caller: GraphqlCallerIdentity): GraphqlAuditEvent[] {
      const input = parseWithSchema<ParsedListAuditEventsInput>(listAuditEventsInputSchema, rawInput);
      const requestedLimit = input.limit ?? DEFAULT_LIST_LIMIT;

      assertTeamAccess(input.teamId, caller);
      assertProjectAccess(input.projectId, caller);
      assertIsoTimestamp(input.createdAfter, "createdAfter");

      return dependencies.repositories.auditEvents
        .listAuditEvents({
          action: input.action,
          actorUserId: input.actorUserId,
          createdAfter: input.createdAfter,
          limit: requestedLimit,
          projectId: input.projectId,
          targetId: input.targetId,
          targetType: input.targetType,
          teamId: input.teamId,
        })
        .filter((event) => canAccessAuditEvent(event, caller))
        .map(toGraphqlAuditEvent);
    },

    createMemoryArtifact(rawInput: unknown, caller: GraphqlCallerIdentity): GraphqlMemoryArtifact {
      const input = parseWithSchema<ParsedCreateMemoryArtifactInput>(createMemoryArtifactInputSchema, rawInput);
      const timestamp = now().toISOString();

      assertTeamAccess(input.teamId, caller);
      assertProjectAccess(input.projectId, caller);

      const artifact = dependencies.repositories.memoryArtifacts.createMemoryArtifact({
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

      recordAuditEvent(dependencies.repositories, now, caller, {
        action: "memory_artifact_created",
        projectId: artifact.projectId,
        targetId: artifact.id,
        targetType: "memory_artifact",
        teamId: artifact.teamId,
      });

      return artifact;
    },

    createMemoryCandidate(rawInput: unknown, caller: GraphqlCallerIdentity): GraphqlMemory {
      const input = parseWithSchema<ParsedCreateMemoryCandidateInput>(createMemoryCandidateInputSchema, rawInput);
      const timestamp = now().toISOString();

      assertTeamAccess(input.teamId, caller);
      assertProjectAccess(input.projectId, caller);

      const title = input.title?.trim() ?? `Candidate memory from ${input.sourceArtifactId}`;
      const summary = input.summary?.trim() ?? "Draft memory candidate created through GraphQL and awaiting review.";
      const body =
        input.body?.trim() ?? `Draft memory candidate created from source artifact ${input.sourceArtifactId}.`;

      ensureCandidateContentIsSafe(title, summary, body);

      const candidate = dependencies.repositories.memories.createMemoryCandidate({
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

      recordAuditEvent(dependencies.repositories, now, caller, {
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
    },

    createSkillVersion(rawInput: unknown, caller: GraphqlCallerIdentity): GraphqlSkill {
      const input = parseWithSchema<ParsedCreateSkillVersionInput>(createSkillVersionInputSchema, rawInput);
      const baseSkill = requireAccessibleSkill(dependencies.repositories, input.baseSkillId, caller, "version");
      const timestamp = now().toISOString();

      if (baseSkill.status !== "approved" && baseSkill.status !== "deprecated") {
        throw new MemoraGraphqlServiceError(
          "ConflictError",
          `Skill ${baseSkill.id} must be approved or deprecated before a new draft version can be created.`,
        );
      }

      assertSkillSourceMemoriesAccessible(dependencies.repositories, input.sourceMemoryIds, caller);

      const existingSkills = dependencies.repositories.skills.listSkills({
        limit: SEARCH_SCAN_LIMIT,
        name: baseSkill.name,
        ownerTeamId: baseSkill.ownerTeamId,
      });
      const version = input.version ?? chooseNextSkillVersion(baseSkill.version, existingSkills);

      if (existingSkills.some((skill) => skill.version === version)) {
        throw new MemoraGraphqlServiceError("ConflictError", `Skill ${baseSkill.name} already has version ${version}.`);
      }

      const skill = dependencies.repositories.skills.createSkill({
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

      recordAuditEvent(dependencies.repositories, now, caller, {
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
    },

    deprecateMemory(rawId: unknown, caller: GraphqlCallerIdentity): GraphqlMemory {
      return transitionMemoryStatus(dependencies.repositories, now, caller, rawId, "approved", "deprecated");
    },

    deprecateSkill(rawId: unknown, caller: GraphqlCallerIdentity, rawReviewNotes?: unknown): GraphqlSkill {
      return transitionSkillStatus(
        dependencies.repositories,
        now,
        caller,
        rawId,
        "approved",
        "deprecated",
        rawReviewNotes,
      );
    },

    dismissMemoryConflict(rawInput: unknown, caller: GraphqlCallerIdentity): GraphqlMemoryConflict {
      return transitionMemoryConflictStatus(dependencies.repositories, now, caller, rawInput, "dismissed");
    },

    enqueueMemoryCandidateExtractionJob(rawInput: unknown, caller: GraphqlCallerIdentity): GraphqlJobRun {
      const input = parseWithSchema<ParsedEnqueueMemoryCandidateExtractionJobInput>(
        enqueueMemoryCandidateExtractionJobInputSchema,
        rawInput,
      );

      assertTeamAccess(input.teamId, caller);

      const artifact = requireAccessibleMemoryArtifact(
        dependencies.repositories,
        input.sourceArtifactId,
        caller,
        "enqueue extraction for",
      );

      if (artifact.teamId !== input.teamId) {
        throw new MemoraGraphqlServiceError(
          "UnauthorizedError",
          `Memory artifact ${artifact.id} does not belong to team ${input.teamId}.`,
        );
      }

      return createOrReuseActiveJobRun(dependencies.repositories.jobRuns, now, {
        createdBy: caller.userId,
        maxAttempts: input.maxAttempts,
        projectId: artifact.projectId,
        sourceArtifactId: artifact.id,
        teamId: artifact.teamId,
        type: "memory_candidate_extraction",
      });
    },

    enqueueMemoryIndexingJobs(rawInput: unknown, caller: GraphqlCallerIdentity): GraphqlJobRun[] {
      const input = parseWithSchema<ParsedEnqueueMemoryIndexingJobsInput>(
        enqueueMemoryIndexingJobsInputSchema,
        rawInput,
      );

      assertTeamAccess(input.teamId, caller);

      const memory = requireAccessibleMemory(dependencies.repositories, input.memoryId, caller, "enqueue indexing for");

      if (memory.teamId !== input.teamId) {
        throw new MemoraGraphqlServiceError(
          "UnauthorizedError",
          `Memory ${memory.id} does not belong to team ${input.teamId}.`,
        );
      }

      if (memory.status !== "approved") {
        throw new MemoraGraphqlServiceError(
          "ConflictError",
          `Memory ${memory.id} must be approved before indexing jobs can be queued.`,
        );
      }

      const chunkingJob = createOrReuseActiveJobRun(dependencies.repositories.jobRuns, now, {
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

      const vectorIndexingJob = createOrReuseActiveJobRun(dependencies.repositories.jobRuns, now, {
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
    },

    jobRun(rawId: unknown, caller: GraphqlCallerIdentity): GraphqlJobRun | null {
      const id = parseWithSchema<string>(memoryIdentifierSchema, rawId);
      const job = dependencies.repositories.jobRuns.getJobRunById(id);

      if (!job) {
        return null;
      }

      return canAccessJobRun(job, dependencies.repositories, caller) ? job : null;
    },

    jobRuns(rawInput: unknown, caller: GraphqlCallerIdentity): GraphqlJobRun[] {
      const input = parseWithSchema<ParsedListJobRunsInput>(listJobRunsInputSchema, rawInput);
      const requestedLimit = input.limit ?? DEFAULT_LIST_LIMIT;

      assertTeamAccess(input.teamId, caller);
      assertProjectAccess(input.projectId, caller);

      return dependencies.repositories.jobRuns
        .listJobRuns({
          limit: requestedLimit,
          memoryId: input.memoryId,
          projectId: input.projectId,
          sourceArtifactId: input.sourceArtifactId,
          status: input.status,
          teamId: input.teamId,
          type: input.type,
        })
        .filter((job) => canAccessJobRun(job, dependencies.repositories, caller));
    },

    memory(rawId: unknown, caller: GraphqlCallerIdentity): GraphqlMemory | null {
      const id = parseWithSchema<string>(memoryIdentifierSchema, rawId);
      const memory = dependencies.repositories.memories.getMemoryById(id);

      if (!memory) {
        return null;
      }

      return canAccessMemory(memory, caller) ? memory : null;
    },

    memoryArtifact(rawId: unknown, caller: GraphqlCallerIdentity): GraphqlMemoryArtifact | null {
      const id = parseWithSchema<string>(memoryIdentifierSchema, rawId);
      const artifact = dependencies.repositories.memoryArtifacts.getMemoryArtifactById(id);

      if (!artifact) {
        return null;
      }

      return canAccessMemoryArtifact(artifact, caller) ? artifact : null;
    },

    memoryConflict(rawId: unknown, caller: GraphqlCallerIdentity): GraphqlMemoryConflict | null {
      const id = parseWithSchema<string>(memoryIdentifierSchema, rawId);
      const conflict = dependencies.repositories.memoryConflicts.getMemoryConflictById(id);

      if (!conflict) {
        return null;
      }

      return canAccessMemoryConflict(conflict, dependencies.repositories, caller) ? conflict : null;
    },

    memoryConflicts(rawInput: unknown, caller: GraphqlCallerIdentity): GraphqlMemoryConflict[] {
      const input = parseWithSchema<ParsedListMemoryConflictsInput>(listMemoryConflictsInputSchema, rawInput);
      const requestedLimit = input.limit ?? DEFAULT_LIST_LIMIT;

      assertTeamAccess(input.teamId, caller);
      assertProjectAccess(input.projectId, caller);

      return dependencies.repositories.memoryConflicts
        .listMemoryConflicts({
          conflictType: input.conflictType,
          limit: requestedLimit,
          memoryId: input.memoryId,
          projectId: input.projectId,
          severity: input.severity,
          status: input.status,
          teamId: input.teamId,
        })
        .filter((conflict) => canAccessMemoryConflict(conflict, dependencies.repositories, caller));
    },

    memoryArtifacts(rawInput: unknown, caller: GraphqlCallerIdentity): GraphqlMemoryArtifact[] {
      const input = parseWithSchema<ParsedListMemoryArtifactsInput>(listMemoryArtifactsInputSchema, rawInput);
      const requestedLimit = input.limit ?? DEFAULT_LIST_LIMIT;

      assertTeamAccess(input.teamId, caller);
      assertProjectAccess(input.projectId, caller);
      assertIsoTimestamp(input.createdAfter, "createdAfter");

      return dependencies.repositories.memoryArtifacts
        .listMemoryArtifacts({
          createdAfter: input.createdAfter,
          createdBy: input.createdBy,
          limit: requestedLimit,
          projectId: input.projectId,
          sourceType: input.sourceType,
          suggestedVisibility: input.suggestedVisibility,
          teamId: input.teamId,
        })
        .filter((artifact) => canAccessMemoryArtifact(artifact, caller));
    },

    rejectMemory(rawId: unknown, caller: GraphqlCallerIdentity, rawReviewNotes?: unknown): GraphqlMemory {
      return transitionMemoryStatus(dependencies.repositories, now, caller, rawId, "draft", "rejected", rawReviewNotes);
    },

    rejectSkill(rawId: unknown, caller: GraphqlCallerIdentity, rawReviewNotes?: unknown): GraphqlSkill {
      return transitionSkillStatus(dependencies.repositories, now, caller, rawId, "draft", "rejected", rawReviewNotes);
    },

    resolveMemoryConflict(rawInput: unknown, caller: GraphqlCallerIdentity): GraphqlMemoryConflict {
      return transitionMemoryConflictStatus(dependencies.repositories, now, caller, rawInput, "resolved");
    },

    retrievalTrace(rawId: unknown, caller: GraphqlCallerIdentity): GraphqlRetrievalTrace | null {
      const id = parseWithSchema<string>(memoryIdentifierSchema, rawId);
      const trace = dependencies.repositories.retrievalTraces.getRetrievalTraceById(id);

      if (!trace) {
        return null;
      }

      return canAccessRetrievalTrace(trace, caller)
        ? toGraphqlRetrievalTrace(trace, dependencies.repositories, caller)
        : null;
    },

    retrievalTraces(rawInput: unknown, caller: GraphqlCallerIdentity): GraphqlRetrievalTrace[] {
      const input = parseWithSchema<ParsedListRetrievalTracesInput>(listRetrievalTracesInputSchema, rawInput);
      const requestedLimit = input.limit ?? DEFAULT_LIST_LIMIT;

      assertTeamAccess(input.teamId, caller);
      assertProjectAccess(input.projectId, caller);
      assertIsoTimestamp(input.createdAfter, "createdAfter");

      return dependencies.repositories.retrievalTraces
        .listRetrievalTraces({
          callerUserId: input.callerUserId,
          createdAfter: input.createdAfter,
          limit: requestedLimit,
          projectId: input.projectId,
          teamId: input.teamId,
        })
        .filter((trace) => canAccessRetrievalTrace(trace, caller))
        .map((trace) => toGraphqlRetrievalTrace(trace, dependencies.repositories, caller));
    },

    async searchMemories(rawInput: unknown, caller: GraphqlCallerIdentity): Promise<GraphqlMemory[]> {
      const input = parseWithSchema<ParsedSearchMemoriesInput>(searchMemoriesInputSchema, rawInput);
      const requestedLimit = input.limit ?? DEFAULT_LIST_LIMIT;

      assertTeamAccess(input.teamId, caller);
      assertProjectAccess(input.projectId, caller);
      assertUpdatedAfterIsValid(input.updatedAfter);

      const query = input.query;

      if (query && memorySearch && shouldUseRetrievalSearch(input)) {
        const retrievalResults = await memorySearch.searchMemories(
          createRetrievalSearchRequest(input, caller, query, requestedLimit),
        );
        const retrievedMemories = hydrateRetrievalSearchResults(
          dependencies.repositories,
          caller,
          input,
          retrievalResults,
        );

        if (retrievedMemories.length > 0) {
          return retrievedMemories;
        }
      }

      const scanLimit = input.query ? Math.max(requestedLimit, SEARCH_SCAN_LIMIT) : requestedLimit;
      const memories = dependencies.repositories.memories.listMemories({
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
    },

    skill(rawId: unknown, caller: GraphqlCallerIdentity): GraphqlSkill | null {
      const id = parseWithSchema<string>(memoryIdentifierSchema, rawId);
      const skill = dependencies.repositories.skills.getSkillById(id);

      if (!skill) {
        return null;
      }

      return canAccessSkill(skill, caller) ? skill : null;
    },

    skills(rawInput: unknown, caller: GraphqlCallerIdentity): GraphqlSkill[] {
      const input = parseWithSchema<ParsedListSkillsInput>(listSkillsInputSchema, rawInput);
      const requestedLimit = input.limit ?? DEFAULT_LIST_LIMIT;

      assertTeamAccess(input.ownerTeamId, caller);
      assertProjectAccess(input.projectId, caller);

      return dependencies.repositories.skills
        .listSkills({
          limit: requestedLimit,
          isLatestApproved: input.isLatestApproved,
          name: input.name,
          ownerTeamId: input.ownerTeamId,
          parentSkillId: input.parentSkillId,
          projectId: input.projectId,
          status: input.status,
        })
        .filter((skill) => canAccessSkill(skill, caller));
    },

    updateMemoryCandidate(rawInput: unknown, caller: GraphqlCallerIdentity): GraphqlMemory {
      const input = parseWithSchema<ParsedUpdateMemoryCandidateInput>(updateMemoryCandidateInputSchema, rawInput);
      const memory = requireMutableMemory(dependencies.repositories, input.id, caller);

      if (memory.status !== "draft") {
        throw new MemoraGraphqlServiceError(
          "ConflictError",
          `Memory ${memory.id} must be draft before candidate fields can be edited.`,
        );
      }

      ensureCandidateContentIsSafe(input.title, input.summary, input.body, input.reviewNotes ?? "");

      const updatedMemory = dependencies.repositories.memories.updateMemoryCandidate({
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
        throw new MemoraGraphqlServiceError("InternalError", `Failed to update memory ${memory.id}.`);
      }

      return updatedMemory;
    },
  };
}

export type MemoraGraphqlServices = ReturnType<typeof createMemoraGraphqlServices>;

export async function createMemoraGraphqlServer(
  options: CreateMemoraGraphqlServerOptions = {},
): Promise<CreatedMemoraGraphqlServer> {
  const resolvedRepositories = await resolveRepositories(options);
  const services = createMemoraGraphqlServices({
    now: options.now,
    repositories: resolvedRepositories.repositories,
    retrieval: {
      ...options.retrieval,
      memorySearch:
        options.retrieval?.memorySearch ??
        createApiMemorySearchService(resolvedRepositories.repositories, {
          embeddingProvider: options.embeddingProvider,
        }),
    },
  });
  const rootValue = createRootValue(services);
  const customGetCaller = options.getCaller;
  const getCaller: GetCaller = (request) => {
    if (customGetCaller) {
      return customGetCaller(request);
    }

    return resolveCallerFromEnvironment();
  };
  const server = createServer((request, response) => {
    void handleHttpRequest(request, response, {
      getCaller,
      rootValue,
      schema: memoraGraphqlSchema,
    });
  });

  return {
    async close(): Promise<void> {
      await closeHttpServer(server);

      if (resolvedRepositories.ownsConnection) {
        resolvedRepositories.connection?.close();
      }
    },

    executeOperation(input: ExecuteMemoraGraphqlOperationInput): Promise<ExecutionResult> {
      return graphql({
        contextValue: { caller: input.caller },
        operationName: input.operationName,
        rootValue,
        schema: memoraGraphqlSchema,
        source: input.query,
        variableValues: input.variables,
      });
    },

    async listen(
      listenOptions: { host?: string; port?: number } = {},
    ): Promise<{ host: string; port: number; url: string }> {
      const host = listenOptions.host ?? "127.0.0.1";
      const port = listenOptions.port ?? 4000;

      await listenHttpServer(server, port, host);

      return {
        host,
        port,
        url: `http://${host}:${port}${GRAPHQL_PATH}`,
      };
    },

    server,
    services,
  };
}

export async function startMemoraGraphqlServer(
  options: CreateMemoraGraphqlServerOptions & { host?: string; port?: number } = {},
): Promise<StartedMemoraGraphqlServer> {
  await initializeLogger({ serviceName: MEMORA_API_SERVICE_NAME });

  const createdServer = await createMemoraGraphqlServer(options);
  const listening = await createdServer.listen({
    host: options.host,
    port: options.port,
  });

  logger.info(`Memora GraphQL API listening on ${listening.url}`);

  return {
    ...createdServer,
    ...listening,
  };
}

function assertProjectAccess(projectId: string | undefined, caller: GraphqlCallerIdentity): void {
  if (!projectId || caller.projectIds.length === 0) {
    return;
  }

  if (!caller.projectIds.includes(projectId)) {
    throw new MemoraGraphqlServiceError("UnauthorizedError", `Caller is not authorized for project ${projectId}.`);
  }
}

function assertTeamAccess(teamId: string, caller: GraphqlCallerIdentity): void {
  if (!caller.teamId) {
    throw new MemoraGraphqlServiceError(
      "UnauthorizedError",
      "Caller team scope is required. Set MEMORA_API_TEAM_ID or inject an authenticated caller.",
    );
  }

  if (caller.teamId !== teamId) {
    throw new MemoraGraphqlServiceError("UnauthorizedError", `Caller is not authorized for team ${teamId}.`);
  }
}

function assertUpdatedAfterIsValid(updatedAfter: string | undefined): void {
  assertIsoTimestamp(updatedAfter, "updatedAfter");
}

function assertIsoTimestamp(value: string | undefined, fieldName: string): void {
  if (!value) {
    return;
  }

  const parsedDate = new Date(value);
  if (Number.isNaN(parsedDate.valueOf())) {
    throw new MemoraGraphqlServiceError("ValidationError", `${fieldName} must be a valid ISO timestamp.`);
  }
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

function canAccessMemoryConflict(
  conflict: PersistedMemoryConflict,
  repositories: ApiRepositories,
  caller: GraphqlCallerIdentity,
): boolean {
  if (!caller.teamId || caller.teamId !== conflict.teamId) {
    return false;
  }

  if (conflict.projectId && caller.projectIds.length > 0 && !caller.projectIds.includes(conflict.projectId)) {
    return false;
  }

  const memoryA = repositories.memories.getMemoryById(conflict.memoryAId);
  const memoryB = repositories.memories.getMemoryById(conflict.memoryBId);

  return Boolean(memoryA && memoryB && canAccessMemory(memoryA, caller) && canAccessMemory(memoryB, caller));
}

function canAccessRetrievalTrace(trace: PersistedRetrievalTrace, caller: GraphqlCallerIdentity): boolean {
  if (!caller.teamId || caller.teamId !== trace.teamId) {
    return false;
  }

  if (trace.projectIds && caller.projectIds.length > 0) {
    return trace.projectIds.every((projectId) => caller.projectIds.includes(projectId));
  }

  return true;
}

function toGraphqlRetrievalTrace(
  trace: PersistedRetrievalTrace,
  repositories: ApiRepositories,
  caller: GraphqlCallerIdentity,
): GraphqlRetrievalTrace {
  const finalMemories = trace.finalMemoryIds
    .map((memoryId) => repositories.memories.getMemoryById(memoryId))
    .filter((memory): memory is PersistedMemory => memory !== null && canAccessMemory(memory, caller))
    .map(toGraphqlRetrievalTraceMemory);

  return {
    callerUserId: trace.callerUserId,
    createdAt: trace.createdAt,
    denseResultIds: trace.denseResultIds,
    finalMemories,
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

function canAccessJobRun(job: PersistedJobRun, repositories: ApiRepositories, caller: GraphqlCallerIdentity): boolean {
  if (!caller.teamId || caller.teamId !== job.teamId) {
    return false;
  }

  if (job.projectId && caller.projectIds.length > 0 && !caller.projectIds.includes(job.projectId)) {
    return false;
  }

  if (job.sourceArtifactId) {
    const artifact = repositories.memoryArtifacts.getMemoryArtifactById(job.sourceArtifactId);
    return artifact ? canAccessMemoryArtifact(artifact, caller) : job.createdBy === caller.userId;
  }

  if (job.memoryId) {
    const memory = repositories.memories.getMemoryById(job.memoryId);
    return memory ? canAccessMemory(memory, caller) : job.createdBy === caller.userId;
  }

  return job.createdBy === caller.userId;
}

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

function closeHttpServer(server: HttpServer): Promise<void> {
  if (!server.listening) {
    return Promise.resolve();
  }

  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error) {
        reject(error);
        return;
      }

      resolve();
    });
  });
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

function createApiMemorySearchService(
  repositories: ApiRepositories,
  options: {
    embeddingProvider?: DenseEmbeddingProvider;
  } = {},
): MemorySearchService {
  const vectorRepository = repositories.memoryChunkVectors ?? createEmptyVectorSearchRepository();

  return createHybridMemorySearchService({
    denseRetriever: createDenseRetriever(
      vectorRepository,
      options.embeddingProvider ?? createDefaultDenseEmbeddingProvider(),
    ),
    fusionEngine: createRankFusionEngine(),
    lexicalRetriever: createLexicalRetriever(repositories.memoryChunks),
    queryAnalyzer: createQueryAnalyzer(),
    weightChooser: createRetrievalWeightChooser(),
  });
}

function createEmptyVectorSearchRepository(): DenseMemoryChunkVectorSearchRepository {
  return {
    searchMemoryChunksVector(): [] {
      return [];
    },
  };
}

function shouldUseRetrievalSearch(input: ParsedSearchMemoriesInput): boolean {
  return !input.status || input.status === "approved" || input.status === "deprecated";
}

function createRootValue(services: MemoraGraphqlServices): Record<string, unknown> {
  return {
    approveMemory: ({ id, reviewNotes }: { id: string; reviewNotes?: string }, context: unknown) =>
      executeResolver(() => services.approveMemory(id, getCallerFromContext(context), reviewNotes)),
    approveSkill: ({ id, reviewNotes }: { id: string; reviewNotes?: string }, context: unknown) =>
      executeResolver(() => services.approveSkill(id, getCallerFromContext(context), reviewNotes)),
    auditEvents: ({ input }: { input: Record<string, unknown> }, context: unknown) =>
      executeResolver(() => services.auditEvents(input, getCallerFromContext(context))),
    createMemoryArtifact: ({ input }: { input: Record<string, unknown> }, context: unknown) =>
      executeResolver(() => services.createMemoryArtifact(input, getCallerFromContext(context))),
    createMemoryCandidate: ({ input }: { input: Record<string, unknown> }, context: unknown) =>
      executeResolver(() => services.createMemoryCandidate(input, getCallerFromContext(context))),
    createSkillVersion: ({ input }: { input: Record<string, unknown> }, context: unknown) =>
      executeResolver(() => services.createSkillVersion(input, getCallerFromContext(context))),
    deprecateMemory: ({ id }: { id: string }, context: unknown) =>
      executeResolver(() => services.deprecateMemory(id, getCallerFromContext(context))),
    deprecateSkill: ({ id, reviewNotes }: { id: string; reviewNotes?: string }, context: unknown) =>
      executeResolver(() => services.deprecateSkill(id, getCallerFromContext(context), reviewNotes)),
    dismissMemoryConflict: ({ input }: { input: Record<string, unknown> }, context: unknown) =>
      executeResolver(() => services.dismissMemoryConflict(input, getCallerFromContext(context))),
    enqueueMemoryCandidateExtractionJob: ({ input }: { input: Record<string, unknown> }, context: unknown) =>
      executeResolver(() => services.enqueueMemoryCandidateExtractionJob(input, getCallerFromContext(context))),
    enqueueMemoryIndexingJobs: ({ input }: { input: Record<string, unknown> }, context: unknown) =>
      executeResolver(() => services.enqueueMemoryIndexingJobs(input, getCallerFromContext(context))),
    jobRun: ({ id }: { id: string }, context: unknown) =>
      executeResolver(() => services.jobRun(id, getCallerFromContext(context))),
    jobRuns: ({ input }: { input: Record<string, unknown> }, context: unknown) =>
      executeResolver(() => services.jobRuns(input, getCallerFromContext(context))),
    memory: ({ id }: { id: string }, context: unknown) =>
      executeResolver(() => services.memory(id, getCallerFromContext(context))),
    memoryArtifact: ({ id }: { id: string }, context: unknown) =>
      executeResolver(() => services.memoryArtifact(id, getCallerFromContext(context))),
    memoryArtifacts: ({ input }: { input: Record<string, unknown> }, context: unknown) =>
      executeResolver(() => services.memoryArtifacts(input, getCallerFromContext(context))),
    memoryConflict: ({ id }: { id: string }, context: unknown) =>
      executeResolver(() => services.memoryConflict(id, getCallerFromContext(context))),
    memoryConflicts: ({ input }: { input: Record<string, unknown> }, context: unknown) =>
      executeResolver(() => services.memoryConflicts(input, getCallerFromContext(context))),
    rejectMemory: ({ id, reviewNotes }: { id: string; reviewNotes?: string }, context: unknown) =>
      executeResolver(() => services.rejectMemory(id, getCallerFromContext(context), reviewNotes)),
    rejectSkill: ({ id, reviewNotes }: { id: string; reviewNotes?: string }, context: unknown) =>
      executeResolver(() => services.rejectSkill(id, getCallerFromContext(context), reviewNotes)),
    resolveMemoryConflict: ({ input }: { input: Record<string, unknown> }, context: unknown) =>
      executeResolver(() => services.resolveMemoryConflict(input, getCallerFromContext(context))),
    retrievalTrace: ({ id }: { id: string }, context: unknown) =>
      executeResolver(() => services.retrievalTrace(id, getCallerFromContext(context))),
    retrievalTraces: ({ input }: { input: Record<string, unknown> }, context: unknown) =>
      executeResolver(() => services.retrievalTraces(input, getCallerFromContext(context))),
    searchMemories: ({ input }: { input: Record<string, unknown> }, context: unknown) =>
      executeResolver(() => services.searchMemories(input, getCallerFromContext(context))),
    skill: ({ id }: { id: string }, context: unknown) =>
      executeResolver(() => services.skill(id, getCallerFromContext(context))),
    skills: ({ input }: { input: Record<string, unknown> }, context: unknown) =>
      executeResolver(() => services.skills(input, getCallerFromContext(context))),
    updateMemoryCandidate: ({ input }: { input: Record<string, unknown> }, context: unknown) =>
      executeResolver(() => services.updateMemoryCandidate(input, getCallerFromContext(context))),
  };
}

function ensureCandidateContentIsSafe(...values: string[]): void {
  const joinedContent = values.join("\n");

  for (const pattern of SENSITIVE_CONTENT_PATTERNS) {
    if (pattern.test(joinedContent)) {
      throw new MemoraGraphqlServiceError(
        "ValidationError",
        "Candidate content appears to contain a secret or credential and was rejected.",
      );
    }
  }

  for (const pattern of PROMPT_INJECTION_PATTERNS) {
    if (pattern.test(joinedContent)) {
      throw new MemoraGraphqlServiceError(
        "ValidationError",
        "Candidate content appears to contain prompt-injection instructions and was rejected.",
      );
    }
  }
}

async function executeResolver<T>(callback: () => T | Promise<T>): Promise<T> {
  try {
    return await callback();
  } catch (error) {
    throw normalizeGraphqlError(error);
  }
}

function hydrateRetrievalSearchResults(
  repositories: ApiRepositories,
  caller: GraphqlCallerIdentity,
  input: ParsedSearchMemoriesInput,
  results: readonly SearchMemoryResult[],
): GraphqlMemory[] {
  const orderedMemoryIds = [...new Set(results.map((result) => result.memoryId))];

  if (orderedMemoryIds.length === 0) {
    return [];
  }

  const memories = repositories.memories.listMemories({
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
    .map((memoryId) => memoriesById.get(memoryId))
    .filter((memory): memory is PersistedMemory => memory !== undefined)
    .filter((memory) => canAccessMemory(memory, caller));
}

function getCallerFromContext(context: unknown): GraphqlCallerIdentity {
  if (
    typeof context === "object" &&
    context !== null &&
    "caller" in context &&
    typeof (context as { caller?: unknown }).caller === "object" &&
    (context as { caller?: unknown }).caller !== null
  ) {
    return (context as { caller: GraphqlCallerIdentity }).caller;
  }

  throw new MemoraGraphqlServiceError("InternalError", "GraphQL caller context was not set.");
}

async function handleHttpRequest(
  request: IncomingMessage,
  response: ServerResponse,
  options: {
    getCaller: GetCaller;
    rootValue: Record<string, unknown>;
    schema: GraphQLSchema;
  },
): Promise<void> {
  const requestUrl = new URL(request.url ?? "/", "http://localhost");

  if (request.method === "GET" && requestUrl.pathname === HEALTH_PATH) {
    sendJson(response, 200, { status: "ok" });
    return;
  }

  if (requestUrl.pathname !== GRAPHQL_PATH) {
    sendJson(response, 404, {
      errors: [{ message: `Unknown endpoint ${requestUrl.pathname}.` }],
    });
    return;
  }

  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    sendJson(response, 405, {
      errors: [{ message: "Only POST is supported for GraphQL requests." }],
    });
    return;
  }

  try {
    const body = await readRequestBody(request);
    const operation = parseGraphqlHttpRequest(body);
    const caller = await options.getCaller(request);
    const result = await graphql({
      contextValue: { caller },
      operationName: operation.operationName,
      rootValue: options.rootValue,
      schema: options.schema,
      source: operation.query,
      variableValues: operation.variables,
    });

    sendJson(response, 200, result);
  } catch (error) {
    const normalizedError = normalizeGraphqlError(error);

    sendJson(response, errorStatusCode(normalizedError), {
      errors: [
        {
          extensions: normalizedError.extensions,
          message: normalizedError.message,
        },
      ],
    });
  }
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function listenHttpServer(server: HttpServer, port: number, host: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const handleError = (error: Error): void => {
      server.off("error", handleError);
      reject(error);
    };

    server.once("error", handleError);
    server.listen(port, host, () => {
      server.off("error", handleError);
      resolve();
    });
  });
}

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

function normalizeGraphqlError(error: unknown): GraphQLError {
  if (error instanceof GraphQLError) {
    return error;
  }

  if (error instanceof MemoraGraphqlServiceError) {
    return new GraphQLError(error.message, {
      extensions: {
        code: error.code,
      },
    });
  }

  if (isZodLikeError(error)) {
    const details = error.issues.map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`).join("; ");

    return new GraphQLError(details, {
      extensions: {
        code: "ValidationError",
      },
    });
  }

  if (error instanceof Error) {
    return new GraphQLError(error.message, {
      extensions: {
        code: "InternalError",
      },
    });
  }

  return new GraphQLError("Unknown GraphQL error.", {
    extensions: {
      code: "InternalError",
    },
  });
}

function normalizeOptionalString(value: string | undefined): string | undefined {
  if (!value) {
    return undefined;
  }

  const normalizedValue = value.trim();
  return normalizedValue.length > 0 ? normalizedValue : undefined;
}

function parseOptionalReviewNotes(value: unknown): string | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }

  if (typeof value !== "string") {
    throw new MemoraGraphqlServiceError("ValidationError", "reviewNotes must be a string when provided.");
  }

  const trimmedValue = value.trim();
  return trimmedValue.length > 0 ? trimmedValue : undefined;
}

function parseCommaSeparatedList(value: string | undefined): string[] {
  if (!value) {
    return [];
  }

  return value
    .split(",")
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0);
}

function parseGraphqlHttpRequest(body: string): {
  operationName?: string;
  query: string;
  variables?: Record<string, unknown>;
} {
  let parsedBody: unknown;

  try {
    parsedBody = JSON.parse(body);
  } catch {
    throw new MemoraGraphqlServiceError("ValidationError", "GraphQL request body must be valid JSON.");
  }

  if (!isRecord(parsedBody)) {
    throw new MemoraGraphqlServiceError("ValidationError", "GraphQL request body must be a JSON object.");
  }

  if (!isNonEmptyString(parsedBody.query)) {
    throw new MemoraGraphqlServiceError("ValidationError", "GraphQL request body must include a query string.");
  }

  if (parsedBody.operationName !== undefined && !isNonEmptyString(parsedBody.operationName)) {
    throw new MemoraGraphqlServiceError("ValidationError", "operationName must be a non-empty string when provided.");
  }

  if (parsedBody.variables !== undefined && !isRecord(parsedBody.variables)) {
    throw new MemoraGraphqlServiceError("ValidationError", "variables must be a JSON object when provided.");
  }

  return {
    operationName: typeof parsedBody.operationName === "string" ? parsedBody.operationName.trim() : undefined,
    query: parsedBody.query.trim(),
    variables: parsedBody.variables as Record<string, unknown> | undefined,
  };
}

function parseWithSchema<T>(schema: { parse(input: unknown): T }, value: unknown): T {
  try {
    return schema.parse(value);
  } catch (error) {
    throw normalizeGraphqlError(error);
  }
}

function readRequestBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = "";

    request.setEncoding("utf8");
    request.on("data", (chunk: string) => {
      body += chunk;
    });
    request.on("end", () => {
      resolve(body);
    });
    request.on("error", reject);
  });
}

function createOrReuseActiveJobRun(
  repository: JobRunRepository,
  now: () => Date,
  input: {
    createdBy: string;
    maxAttempts?: number;
    memoryId?: string;
    metadata?: Record<string, unknown>;
    projectId?: string;
    sourceArtifactId?: string;
    teamId: string;
    type: JobRunType;
  },
): PersistedJobRun {
  const existingJob = findActiveJobRun(repository, input);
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

  return repository.createJobRun(jobRun);
}

function recordAuditEvent(
  repositories: ApiRepositories,
  now: () => Date,
  caller: GraphqlCallerIdentity,
  input: {
    action: PersistedAuditEvent["action"];
    metadata?: Record<string, unknown>;
    projectId?: string;
    targetId: string;
    targetType: PersistedAuditEvent["targetType"];
    teamId: string;
  },
): void {
  repositories.auditEvents.createAuditEvent({
    action: input.action,
    actorUserId: caller.userId,
    createdAt: now().toISOString(),
    id: crypto.randomUUID(),
    metadata: input.metadata,
    projectId: input.projectId,
    targetId: input.targetId,
    targetType: input.targetType,
    teamId: input.teamId,
  });
}

function findActiveJobRun(
  repository: JobRunRepository,
  input: {
    memoryId?: string;
    sourceArtifactId?: string;
    teamId: string;
    type: JobRunType;
  },
): PersistedJobRun | undefined {
  for (const status of ACTIVE_JOB_STATUSES) {
    const [job] = repository.listJobRuns({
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
}

async function resolveRepositories(options: CreateMemoraGraphqlServerOptions): Promise<{
  connection?: SQLiteConnection;
  ownsConnection: boolean;
  repositories: ApiRepositories;
}> {
  if (options.repositories) {
    return {
      connection: undefined,
      ownsConnection: false,
      repositories: options.repositories,
    };
  }

  const connection = await openSQLiteConnection({
    databasePath: options.databasePath,
    enableVectorExtension: isApiVectorSearchEnabled(options),
  });

  try {
    return {
      connection,
      ownsConnection: true,
      repositories: {
        auditEvents: createAuditEventRepository(connection),
        jobRuns: createJobRunRepository(connection),
        memoryChunks: createMemoryChunkRepository(connection),
        memoryChunkVectors: isApiVectorSearchEnabled(options)
          ? createMemoryChunkVectorRepository(connection)
          : undefined,
        memoryConflicts: createMemoryConflictRepository(connection),
        memories: createMemoryRepository(connection),
        memoryArtifacts: createMemoryArtifactRepository(connection),
        retrievalTraces: createRetrievalTraceRepository(connection),
        skills: createSkillRepository(connection),
      },
    };
  } catch (error) {
    connection.close();
    throw normalizeRepositoryInitializationError(error, connection.databasePath);
  }
}

function isApiVectorSearchEnabled(options: CreateMemoraGraphqlServerOptions): boolean {
  return options.enableVectorSearch ?? process.env.MEMORA_API_ENABLE_VECTOR_SEARCH === "true";
}

function normalizeRepositoryInitializationError(error: unknown, databasePath: string): Error {
  if (error instanceof Error && /no such table:/i.test(error.message)) {
    return new Error(
      `Unable to start Memora GraphQL API because the SQLite database at ${databasePath} is not migrated. Run "pnpm db:migrate" from the repository root, or point MEMORA_API_DATABASE_PATH/MEMORA_DATABASE_PATH to an existing migrated database. Original error: ${error.message}`,
    );
  }

  return error instanceof Error ? error : new Error(String(error));
}

function sendJson(response: ServerResponse, statusCode: number, payload: unknown): void {
  response.statusCode = statusCode;
  response.setHeader("content-type", "application/json; charset=utf-8");
  response.end(JSON.stringify(payload));
}

function transitionMemoryStatus(
  repositories: ApiRepositories,
  now: () => Date,
  caller: GraphqlCallerIdentity,
  rawId: unknown,
  expectedStatus: PersistedMemory["status"],
  nextStatus: PersistedMemory["status"],
  rawReviewNotes?: unknown,
): GraphqlMemory {
  const id = parseWithSchema<string>(memoryIdentifierSchema, rawId);
  const memory = requireMutableMemory(repositories, id, caller);
  const timestamp = now().toISOString();

  if (memory.status !== expectedStatus) {
    throw new MemoraGraphqlServiceError(
      "ConflictError",
      `Memory ${memory.id} must be ${expectedStatus} before it can transition to ${nextStatus}.`,
    );
  }

  const updatedMemory = repositories.memories.updateMemoryStatus({
    id: memory.id,
    reviewedAt: timestamp,
    reviewedBy: caller.userId,
    reviewNotes: parseOptionalReviewNotes(rawReviewNotes),
    status: nextStatus,
    updatedAt: timestamp,
  });

  if (!updatedMemory) {
    throw new MemoraGraphqlServiceError("InternalError", `Failed to update memory ${memory.id}.`);
  }

  const actionByStatus: Partial<Record<PersistedMemory["status"], PersistedAuditEvent["action"]>> = {
    approved: "memory_candidate_approved",
    deprecated: "memory_deprecated",
    rejected: "memory_candidate_rejected",
  };
  const auditAction = actionByStatus[nextStatus];

  if (auditAction) {
    recordAuditEvent(repositories, now, caller, {
      action: auditAction,
      metadata: {
        previousStatus: expectedStatus,
        reviewNotes: updatedMemory.reviewNotes,
      },
      projectId: updatedMemory.projectId,
      targetId: updatedMemory.id,
      targetType: "memory",
      teamId: updatedMemory.teamId,
    });
  }

  return updatedMemory;
}

function transitionMemoryConflictStatus(
  repositories: ApiRepositories,
  now: () => Date,
  caller: GraphqlCallerIdentity,
  rawInput: unknown,
  nextStatus: PersistedMemoryConflict["status"],
): GraphqlMemoryConflict {
  const input = parseWithSchema<ParsedUpdateMemoryConflictStatusInput>(updateMemoryConflictStatusInputSchema, rawInput);
  const conflict = requireAccessibleMemoryConflict(repositories, input.id, caller, "mutate");

  if (conflict.status !== "open") {
    throw new MemoraGraphqlServiceError(
      "ConflictError",
      `Memory conflict ${conflict.id} must be open before it can transition to ${nextStatus}.`,
    );
  }

  const updatedConflict = repositories.memoryConflicts.updateMemoryConflictStatus({
    id: conflict.id,
    resolutionNotes: input.resolutionNotes,
    resolvedAt: now().toISOString(),
    resolvedBy: caller.userId,
    status: nextStatus,
  });

  if (!updatedConflict) {
    throw new MemoraGraphqlServiceError("InternalError", `Failed to update memory conflict ${conflict.id}.`);
  }

  return updatedConflict;
}

function transitionSkillStatus(
  repositories: ApiRepositories,
  now: () => Date,
  caller: GraphqlCallerIdentity,
  rawId: unknown,
  expectedStatus: PersistedSkill["status"],
  nextStatus: PersistedSkill["status"],
  rawReviewNotes?: unknown,
): GraphqlSkill {
  const id = parseWithSchema<string>(memoryIdentifierSchema, rawId);
  const reviewNotes = parseOptionalReviewNotes(rawReviewNotes);
  const skill = requireAccessibleSkill(repositories, id, caller, "mutate");
  const timestamp = now().toISOString();

  if (skill.status !== expectedStatus) {
    throw new MemoraGraphqlServiceError(
      "ConflictError",
      `Skill ${skill.id} must be ${expectedStatus} before it can transition to ${nextStatus}.`,
    );
  }

  if (nextStatus === "approved") {
    const supersededSkill = skill.supersedesSkillId
      ? requireAccessibleSkill(repositories, skill.supersedesSkillId, caller, "supersede")
      : undefined;

    if (supersededSkill && supersededSkill.ownerTeamId !== skill.ownerTeamId) {
      throw new MemoraGraphqlServiceError(
        "ConflictError",
        `Skill ${skill.id} cannot supersede skill ${supersededSkill.id} from another team.`,
      );
    }

    const result = repositories.skills.approveSkillVersion({
      approvedAt: timestamp,
      approvedBy: caller.userId,
      id: skill.id,
      reviewNotes,
      supersededSkillId: supersededSkill?.id,
      updatedAt: timestamp,
    });

    if (!result) {
      throw new MemoraGraphqlServiceError("InternalError", `Failed to update skill ${skill.id}.`);
    }

    recordSkillAuditEvent(repositories, now, caller, result.approvedSkill, "skill_approved", expectedStatus, {
      reviewNotes,
      supersedesSkillId: result.approvedSkill.supersedesSkillId,
    });

    if (result.deprecatedSkill && result.deprecatedSkill.id !== result.approvedSkill.id) {
      recordSkillAuditEvent(repositories, now, caller, result.deprecatedSkill, "skill_deprecated", "approved", {
        supersededBySkillId: result.approvedSkill.id,
      });
    }

    return result.approvedSkill;
  }

  const updatedSkill = repositories.skills.updateSkillStatus({
    deprecatedAt: nextStatus === "deprecated" ? timestamp : undefined,
    id: skill.id,
    isLatestApproved: false,
    reviewNotes,
    status: nextStatus,
    updatedAt: timestamp,
  });

  if (!updatedSkill) {
    throw new MemoraGraphqlServiceError("InternalError", `Failed to update skill ${skill.id}.`);
  }

  const actionByStatus: Partial<Record<PersistedSkill["status"], PersistedAuditEvent["action"]>> = {
    deprecated: "skill_deprecated",
    rejected: "skill_rejected",
  };
  const auditAction = actionByStatus[nextStatus];

  if (auditAction) {
    recordSkillAuditEvent(repositories, now, caller, updatedSkill, auditAction, expectedStatus, { reviewNotes });
  }

  return updatedSkill;
}

function recordSkillAuditEvent(
  repositories: ApiRepositories,
  now: () => Date,
  caller: GraphqlCallerIdentity,
  skill: PersistedSkill,
  action: PersistedAuditEvent["action"],
  previousStatus: PersistedSkill["status"],
  metadata: Record<string, unknown> = {},
): void {
  recordAuditEvent(repositories, now, caller, {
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

function assertSkillSourceMemoriesAccessible(
  repositories: ApiRepositories,
  sourceMemoryIds: readonly string[] | undefined,
  caller: GraphqlCallerIdentity,
): void {
  if (!sourceMemoryIds) {
    return;
  }

  for (const memoryId of sourceMemoryIds) {
    const memory = requireAccessibleMemory(repositories, memoryId, caller, "source skill version from");
    if (memory.status !== "approved") {
      throw new MemoraGraphqlServiceError(
        "ConflictError",
        `Skill source memory ${memory.id} must be approved before it can source a skill version.`,
      );
    }
  }
}

function chooseNextSkillVersion(baseVersion: string, existingSkills: readonly PersistedSkill[]): string {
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

function requireAccessibleMemory(
  repositories: ApiRepositories,
  id: string,
  caller: GraphqlCallerIdentity,
  actionDescription: string,
): PersistedMemory {
  const memory = repositories.memories.getMemoryById(id);

  if (!memory) {
    throw new MemoraGraphqlServiceError("NotFoundError", `Memory ${id} was not found.`);
  }

  if (!canAccessMemory(memory, caller)) {
    throw new MemoraGraphqlServiceError(
      "UnauthorizedError",
      `Caller is not authorized to ${actionDescription} memory ${id}.`,
    );
  }

  return memory;
}

function requireAccessibleMemoryArtifact(
  repositories: ApiRepositories,
  id: string,
  caller: GraphqlCallerIdentity,
  actionDescription: string,
): PersistedMemoryArtifact {
  const artifact = repositories.memoryArtifacts.getMemoryArtifactById(id);

  if (!artifact) {
    throw new MemoraGraphqlServiceError("NotFoundError", `Memory artifact ${id} was not found.`);
  }

  if (!canAccessMemoryArtifact(artifact, caller)) {
    throw new MemoraGraphqlServiceError(
      "UnauthorizedError",
      `Caller is not authorized to ${actionDescription} memory artifact ${id}.`,
    );
  }

  return artifact;
}

function requireAccessibleMemoryConflict(
  repositories: ApiRepositories,
  id: string,
  caller: GraphqlCallerIdentity,
  actionDescription: string,
): PersistedMemoryConflict {
  const conflict = repositories.memoryConflicts.getMemoryConflictById(id);

  if (!conflict) {
    throw new MemoraGraphqlServiceError("NotFoundError", `Memory conflict ${id} was not found.`);
  }

  if (!canAccessMemoryConflict(conflict, repositories, caller)) {
    throw new MemoraGraphqlServiceError(
      "UnauthorizedError",
      `Caller is not authorized to ${actionDescription} memory conflict ${id}.`,
    );
  }

  return conflict;
}

function requireAccessibleSkill(
  repositories: ApiRepositories,
  id: string,
  caller: GraphqlCallerIdentity,
  actionDescription: string,
): PersistedSkill {
  const skill = repositories.skills.getSkillById(id);

  if (!skill) {
    throw new MemoraGraphqlServiceError("NotFoundError", `Skill ${id} was not found.`);
  }

  if (!canAccessSkill(skill, caller)) {
    throw new MemoraGraphqlServiceError(
      "UnauthorizedError",
      `Caller is not authorized to ${actionDescription} skill ${id}.`,
    );
  }

  return skill;
}

function requireMutableMemory(
  repositories: ApiRepositories,
  id: string,
  caller: GraphqlCallerIdentity,
): PersistedMemory {
  return requireAccessibleMemory(repositories, id, caller, "mutate");
}

function errorStatusCode(error: GraphQLError): number {
  return error.extensions?.code === "InternalError" ? 500 : 400;
}

type ZodLikeIssue = {
  message: string;
  path: Array<string | number>;
};

type ZodLikeError = {
  issues: ZodLikeIssue[];
  name: string;
};

function isZodLikeError(error: unknown): error is ZodLikeError {
  if (typeof error !== "object" || error === null || !("name" in error) || !("issues" in error)) {
    return false;
  }

  const candidate = error as { issues?: unknown; name?: unknown };
  return candidate.name === "ZodError" && Array.isArray(candidate.issues);
}
