import { mvpData } from "$lib/mvp-data";
import type { ApprovedMemory, AuditEvent, MemoryArtifact, MvpData, ReviewCandidate, SearchResult } from "$lib/mvp-data";
import { WebConfig } from "$lib/server/config";
import { requestGraphql } from "$lib/server/graphql-client";
import {
  JobRunStatus,
  JobRunType,
  MemoryArtifactSourceType,
  MemoryConfidence,
  MemoryConflictSeverity,
  MemoryConflictStatus,
  MemoryConflictType,
  MemoryStatus,
  MemoryType,
  MemoryVisibility,
  SkillStatus,
} from "@memora/core/domain";
import { withLogCategory } from "@memora/core/runtime";
import { Effect, Option, Schema } from "effect";

const WEB_MVP_QUERY = /* GraphQL */ `
  query WebMvp($teamId: ID!, $projectId: ID!) {
    reviewQueue: searchMemories(input: { teamId: $teamId, projectId: $projectId, status: draft, limit: 50 }) {
      body
      confidence
      createdAt
      createdBy
      id
      projectId
      reviewNotes
      sourceArtifactId
      sourceSpan
      status
      summary
      teamId
      title
      type
      updatedAt
      visibility
    }
    memoryArtifacts(input: { teamId: $teamId, projectId: $projectId, limit: 50 }) {
      createdAt
      createdBy
      id
      projectId
      rawTextPath
      sourceType
      suggestedVisibility
      teamId
      title
      updatedAt
    }
    approvedMemories: searchMemories(input: { teamId: $teamId, projectId: $projectId, status: approved, limit: 50 }) {
      body
      confidence
      createdAt
      createdBy
      id
      projectId
      sourceArtifactId
      sourceSpan
      status
      summary
      teamId
      title
      type
      updatedAt
      visibility
    }
    memoryConflicts(input: { teamId: $teamId, projectId: $projectId, limit: 50 }) {
      conflictType
      explanation
      id
      memoryAId
      memoryBId
      severity
      status
    }
    jobRuns(input: { teamId: $teamId, projectId: $projectId, limit: 50 }) {
      attempts
      createdBy
      errorMessage
      finishedAt
      id
      maxAttempts
      memoryId
      projectId
      queuedAt
      sourceArtifactId
      startedAt
      status
      teamId
      type
    }
    skills(input: { ownerTeamId: $teamId, projectId: $projectId, limit: 50 }) {
      approvedAt
      approvedBy
      createdAt
      createdBy
      deprecatedAt
      description
      id
      isLatestApproved
      name
      ownerTeamId
      parentSkillId
      projectId
      promptTemplate
      requiredTools
      reviewNotes
      sourceMemoryIds
      status
      supersedesSkillId
      updatedAt
      version
    }
    traces: retrievalTraces(input: { teamId: $teamId, projectId: $projectId, limit: 50 }) {
      callerUserId
      createdAt
      denseResultIds
      finalMemoryIds
      fusedResultIds
      id
      lexicalResultIds
      omitted {
        duplicate
        lowScore
        stale
        unauthorized
      }
      projectIds
      query
      teamId
    }
    auditEvents(input: { teamId: $teamId, projectId: $projectId, limit: 50 }) {
      action
      actorUserId
      createdAt
      id
      metadataJson
      projectId
      targetId
      targetType
      teamId
    }
  }
`;

// Field nullability follows the API's GraphQL schema (apps/api/src/__snapshots__/schema.graphql).
const NullableString = Schema.NullOr(Schema.String);
const Ids = Schema.Array(Schema.String);

const WorkbenchMemory = Schema.Struct({
  body: Schema.String,
  confidence: Schema.NullOr(MemoryConfidence),
  createdAt: Schema.String,
  createdBy: Schema.String,
  id: Schema.String,
  projectId: NullableString,
  sourceArtifactId: NullableString,
  sourceSpan: NullableString,
  status: MemoryStatus,
  summary: Schema.String,
  teamId: Schema.String,
  title: Schema.String,
  type: MemoryType,
  updatedAt: Schema.String,
  visibility: MemoryVisibility,
});

const WorkbenchQueryData = Schema.Struct({
  approvedMemories: Schema.Array(WorkbenchMemory),
  auditEvents: Schema.Array(
    Schema.Struct({
      action: Schema.String,
      actorUserId: Schema.String,
      createdAt: Schema.String,
      id: Schema.String,
      metadataJson: NullableString,
      projectId: NullableString,
      targetId: Schema.String,
      targetType: Schema.String,
      teamId: Schema.String,
    }),
  ),
  jobRuns: Schema.Array(
    Schema.Struct({
      attempts: Schema.Number,
      createdBy: NullableString,
      errorMessage: NullableString,
      finishedAt: NullableString,
      id: Schema.String,
      maxAttempts: Schema.Number,
      memoryId: NullableString,
      projectId: NullableString,
      queuedAt: Schema.String,
      sourceArtifactId: NullableString,
      startedAt: NullableString,
      status: JobRunStatus,
      teamId: Schema.String,
      type: JobRunType,
    }),
  ),
  memoryArtifacts: Schema.Array(
    Schema.Struct({
      createdAt: Schema.String,
      createdBy: Schema.String,
      id: Schema.String,
      projectId: NullableString,
      rawTextPath: Schema.String,
      sourceType: MemoryArtifactSourceType,
      suggestedVisibility: MemoryVisibility,
      teamId: Schema.String,
      title: Schema.String,
      updatedAt: Schema.String,
    }),
  ),
  memoryConflicts: Schema.Array(
    Schema.Struct({
      conflictType: MemoryConflictType,
      explanation: Schema.String,
      id: Schema.String,
      memoryAId: Schema.String,
      memoryBId: Schema.String,
      severity: MemoryConflictSeverity,
      status: MemoryConflictStatus,
    }),
  ),
  reviewQueue: Schema.Array(Schema.Struct({ ...WorkbenchMemory.fields, reviewNotes: NullableString })),
  skills: Schema.Array(
    Schema.Struct({
      approvedAt: NullableString,
      approvedBy: NullableString,
      createdAt: Schema.String,
      createdBy: Schema.String,
      deprecatedAt: NullableString,
      description: Schema.String,
      id: Schema.String,
      isLatestApproved: Schema.Boolean,
      name: Schema.String,
      ownerTeamId: Schema.String,
      parentSkillId: Schema.String,
      projectId: NullableString,
      promptTemplate: Schema.String,
      requiredTools: Ids,
      reviewNotes: NullableString,
      sourceMemoryIds: Ids,
      status: SkillStatus,
      supersedesSkillId: NullableString,
      updatedAt: Schema.String,
      version: Schema.String,
    }),
  ),
  traces: Schema.Array(
    Schema.Struct({
      callerUserId: Schema.String,
      createdAt: Schema.String,
      denseResultIds: Ids,
      finalMemoryIds: Ids,
      fusedResultIds: Ids,
      id: Schema.String,
      lexicalResultIds: Ids,
      omitted: Schema.Struct({
        duplicate: Schema.Number,
        lowScore: Schema.Number,
        stale: Schema.Number,
        unauthorized: Schema.Number,
      }),
      projectIds: Schema.NullOr(Ids),
      query: Schema.String,
      teamId: Schema.String,
    }),
  ),
});

type WorkbenchQueryData = typeof WorkbenchQueryData.Type;

const decodeMetadata = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown)));

/**
 * Loads the workbench for the configured team and project. When the API is not configured or the
 * request fails, the page shows the sample data and a warning names the reason.
 */
export function loadWorkbench(fetch: typeof globalThis.fetch): Effect.Effect<MvpData, never, WebConfig> {
  return Effect.gen(function* () {
    const { projectId, teamId } = yield* WebConfig;
    const data = yield* requestGraphql({
      data: WorkbenchQueryData,
      fetch,
      query: WEB_MVP_QUERY,
      variables: { projectId, teamId },
    });

    return mapWorkbenchData(data);
  }).pipe(
    Effect.catch((error) =>
      Effect.logWarning("web_workbench_sample_data").pipe(
        Effect.annotateLogs({ error: { message: error.message, type: error._tag } }),
        Effect.as(mvpData),
      ),
    ),
    withLogCategory("web.workbench"),
  );
}

function mapWorkbenchData(data: WorkbenchQueryData): MvpData {
  const openConflicts = data.memoryConflicts.filter((conflict) => conflict.status === "open");
  const candidates = data.reviewQueue.map((memory): ReviewCandidate => ({
    body: memory.body,
    confidence: memory.confidence ?? "medium",
    createdAt: memory.createdAt,
    createdBy: memory.createdBy,
    id: memory.id,
    possibleConflictIds: openConflicts
      .filter((conflict) => conflict.memoryAId === memory.id || conflict.memoryBId === memory.id)
      .map((conflict) => conflict.id),
    projectId: memory.projectId ?? undefined,
    reviewerNotes: memory.reviewNotes ?? "No reviewer notes recorded yet.",
    riskFlags: openConflicts
      .filter((conflict) => conflict.memoryAId === memory.id || conflict.memoryBId === memory.id)
      .map((conflict) => ({ label: conflict.conflictType.replaceAll("_", " "), level: conflict.severity })),
    sourceArtifactId: memory.sourceArtifactId ?? "artifact-unavailable",
    sourceSpan: memory.sourceSpan ?? "source span unavailable",
    status: "draft",
    summary: memory.summary,
    teamId: memory.teamId,
    title: memory.title,
    type: memory.type,
    updatedAt: memory.updatedAt,
    visibility: memory.visibility,
  }));
  const approvedMemories = data.approvedMemories.map((memory): ApprovedMemory => ({
    body: memory.body,
    confidence: memory.confidence ?? "medium",
    id: memory.id,
    projectId: memory.projectId ?? undefined,
    sourceArtifactId: memory.sourceArtifactId ?? "artifact-unavailable",
    sourceSpan: memory.sourceSpan ?? "source span unavailable",
    status: "approved",
    summary: memory.summary,
    tags: [memory.type, memory.visibility],
    teamId: memory.teamId,
    title: memory.title,
    type: memory.type,
    updatedAt: memory.updatedAt,
    visibility: memory.visibility,
  }));
  const artifacts = data.memoryArtifacts.map((artifact): MemoryArtifact => {
    const relatedMemories = [...candidates, ...approvedMemories].filter(
      (memory) => memory.sourceArtifactId === artifact.id,
    );

    return {
      createdAt: artifact.createdAt,
      createdBy: artifact.createdBy,
      excerpt: relatedMemories[0]?.summary ?? `Raw source is stored at ${artifact.rawTextPath}.`,
      id: artifact.id,
      projectId: artifact.projectId ?? undefined,
      rawTextPath: artifact.rawTextPath,
      sourceSpans: relatedMemories.map((memory) => ({
        id: memory.sourceSpan,
        label: memory.sourceSpan,
        text: memory.body,
      })),
      sourceType: artifact.sourceType,
      suggestedVisibility: artifact.suggestedVisibility,
      teamId: artifact.teamId,
      title: artifact.title,
      updatedAt: artifact.updatedAt,
    };
  });
  const searchResults = approvedMemories.map((memory, index): SearchResult => ({
    confidence: memory.confidence,
    denseRank: index + 1,
    excerpt: memory.summary,
    lexicalRank: index + 1,
    memoryId: memory.id,
    rerankScore: Number((0.9 - index * 0.04).toFixed(2)),
    rrfScore: Number((0.035 - index * 0.002).toFixed(4)),
    sourceArtifactId: memory.sourceArtifactId,
    sourceSpan: memory.sourceSpan,
    status: memory.status,
    title: memory.title,
    type: memory.type,
    updatedAt: memory.updatedAt,
    visibility: memory.visibility,
  }));

  return {
    approvedMemories,
    artifacts,
    auditEvents: data.auditEvents.map((event) => ({
      action: event.action,
      actorUserId: event.actorUserId,
      createdAt: event.createdAt,
      id: event.id,
      metadata: parseMetadata(event.metadataJson),
      projectId: event.projectId ?? undefined,
      targetId: event.targetId,
      targetType: event.targetType,
      teamId: event.teamId,
    })),
    candidates,
    conflicts: data.memoryConflicts.map((conflict) => ({
      conflictType: conflict.conflictType,
      explanation: conflict.explanation,
      id: conflict.id,
      memoryAId: conflict.memoryAId,
      memoryBId: conflict.memoryBId,
      recommendedAction: recommendedConflictAction(conflict.status),
      severity: conflict.severity,
    })),
    jobs: data.jobRuns.map((job) => ({
      attempts: job.attempts,
      createdBy: job.createdBy ?? undefined,
      errorMessage: job.errorMessage ?? undefined,
      finishedAt: job.finishedAt ?? undefined,
      id: job.id,
      maxAttempts: job.maxAttempts,
      memoryId: job.memoryId ?? undefined,
      projectId: job.projectId ?? undefined,
      queuedAt: job.queuedAt,
      sourceArtifactId: job.sourceArtifactId ?? undefined,
      startedAt: job.startedAt ?? undefined,
      status: job.status,
      teamId: job.teamId,
      type: job.type,
    })),
    searchResults,
    skills: data.skills.map((skill) => ({
      approvedAt: skill.approvedAt ?? undefined,
      approvedBy: skill.approvedBy ?? undefined,
      createdAt: skill.createdAt,
      createdBy: skill.createdBy,
      deprecatedAt: skill.deprecatedAt ?? undefined,
      description: skill.description,
      id: skill.id,
      isLatestApproved: skill.isLatestApproved,
      name: skill.name,
      ownerTeamId: skill.ownerTeamId,
      parentSkillId: skill.parentSkillId,
      projectId: skill.projectId ?? undefined,
      promptTemplate: skill.promptTemplate,
      reviewNotes: skill.reviewNotes ?? undefined,
      requiredTools: [...skill.requiredTools],
      sourceMemoryIds: [...skill.sourceMemoryIds],
      status: skill.status,
      supersedesSkillId: skill.supersedesSkillId ?? undefined,
      updatedAt: skill.updatedAt,
      version: skill.version,
    })),
    stats: {
      draftCandidates: candidates.length,
      draftSkills: data.skills.filter((skill) => skill.status === "draft").length,
      openConflicts: openConflicts.length,
      riskyCandidates: candidates.filter((candidate) => candidate.riskFlags.length > 0).length,
      workerJobs: data.jobRuns.filter((job) => job.status === "queued" || job.status === "running").length,
    },
    traces: data.traces.map((trace) => ({
      callerUserId: trace.callerUserId,
      createdAt: trace.createdAt,
      denseResultIds: [...trace.denseResultIds],
      finalMemoryIds: [...trace.finalMemoryIds],
      fusedResultIds: [...trace.fusedResultIds],
      id: trace.id,
      lexicalResultIds: [...trace.lexicalResultIds],
      omitted: trace.omitted,
      projectIds: trace.projectIds ? [...trace.projectIds] : [],
      query: trace.query,
      teamId: trace.teamId,
    })),
  };
}

function parseMetadata(value: string | null): AuditEvent["metadata"] {
  return value ? Option.getOrUndefined(decodeMetadata(value)) : undefined;
}

function recommendedConflictAction(status: MemoryConflictStatus): string {
  if (status === "resolved") {
    return "Resolution has been recorded. Review audit events for the final decision.";
  }

  if (status === "dismissed") {
    return "Conflict was dismissed. Keep both records visible for provenance.";
  }

  return "Compare both records, then choose supersession, rejection, dismissal, or request changes.";
}
