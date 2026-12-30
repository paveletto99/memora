import type {
  AuditAction,
  AuditTargetType,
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

export type {
  AuditAction,
  AuditTargetType,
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
};

export type PersistedMemoryArtifact = {
  contentHash?: string;
  createdAt: string;
  createdBy: string;
  id: string;
  projectId?: string;
  rawTextPath: string;
  sourceType: MemoryArtifactSourceType;
  suggestedVisibility: MemoryVisibility;
  teamId: string;
  title: string;
  updatedAt: string;
};

export type CreateMemoryArtifactInput = PersistedMemoryArtifact;

export type ListMemoryArtifactsOptions = {
  createdAfter?: string;
  createdBy?: string;
  limit?: number;
  projectId?: string;
  sourceType?: MemoryArtifactSourceType;
  suggestedVisibility?: MemoryVisibility;
  teamId?: string;
};

export type PersistedSkill = {
  approvedAt?: string;
  approvedBy?: string;
  createdAt: string;
  createdBy: string;
  deprecatedAt?: string;
  description: string;
  id: string;
  isLatestApproved: boolean;
  name: string;
  ownerTeamId: string;
  parentSkillId: string;
  projectId?: string;
  promptTemplate: string;
  requiredTools: Array<string>;
  reviewNotes?: string;
  sourceMemoryIds: Array<string>;
  status: SkillStatus;
  supersedesSkillId?: string;
  updatedAt: string;
  version: string;
};

export type CreateSkillInput = Omit<PersistedSkill, "isLatestApproved" | "parentSkillId"> & {
  isLatestApproved?: boolean;
  parentSkillId?: string;
};

export type ListSkillsOptions = {
  isLatestApproved?: boolean;
  limit?: number;
  name?: string;
  ownerTeamId?: string;
  parentSkillId?: string;
  projectId?: string;
  /** Keeps skills without a project and skills of these projects. When empty, keeps skills of every project. */
  projectIds?: ReadonlyArray<string>;
  status?: SkillStatus;
  supersedesSkillId?: string;
};

export type UpdateSkillStatusInput = {
  approvedAt?: string;
  approvedBy?: string;
  deprecatedAt?: string;
  id: string;
  isLatestApproved?: boolean;
  reviewNotes?: string;
  status: SkillStatus;
  updatedAt: string;
};

export type ApproveSkillVersionInput = {
  approvedAt: string;
  approvedBy: string;
  id: string;
  reviewNotes?: string;
  supersededSkillId?: string;
  updatedAt: string;
};

export type ApproveSkillVersionResult = {
  approvedSkill: PersistedSkill;
  deprecatedSkill?: PersistedSkill;
};

/**
 * A JSON object stored in a `*_json` column. Properties whose value is `undefined` are left out when
 * it is written, as `JSON.stringify` does, so optional fields can be passed through; an object read
 * back never holds `undefined`.
 */
export type JsonMetadata = { readonly [key: string]: JsonMetadataValue | undefined };

export type JsonMetadataValue = null | boolean | number | string | ReadonlyArray<JsonMetadataValue> | JsonMetadata;

export type PersistedAuditEvent = {
  action: AuditAction;
  actorUserId: string;
  createdAt: string;
  id: string;
  metadata?: JsonMetadata;
  projectId?: string;
  targetId: string;
  targetType: AuditTargetType;
  teamId: string;
};

export type CreateAuditEventInput = PersistedAuditEvent;

export type ListAuditEventsOptions = {
  action?: AuditAction;
  actorUserId?: string;
  createdAfter?: string;
  limit?: number;
  projectId?: string;
  targetId?: string;
  targetType?: AuditTargetType;
  teamId?: string;
};

export type PersistedRetrievalTrace = {
  callerUserId: string;
  createdAt: string;
  denseResultIds: Array<string>;
  finalMemoryIds: Array<string>;
  fusedResultIds: Array<string>;
  id: string;
  lexicalResultIds: Array<string>;
  metadata?: RetrievalTraceMetadata;
  omitted: {
    duplicate: number;
    lowScore: number;
    stale: number;
    unauthorized: number;
  };
  projectIds?: Array<string>;
  query: string;
  teamId: string;
};

export type CreateRetrievalTraceInput = PersistedRetrievalTrace;

export type RetrievalTraceMetadata = {
  denseResultCount?: number;
  denseWeight?: number;
  exactnessScore?: number;
  finalMemoryCount?: number;
  fusedResultCount?: number;
  intent?: string;
  lexicalResultCount?: number;
  lexicalWeight?: number;
  semanticScore?: number;
};

export type ListRetrievalTracesOptions = {
  callerUserId?: string;
  createdAfter?: string;
  limit?: number;
  projectId?: string;
  teamId?: string;
};

export type PersistedMemoryConflict = {
  conflictType: MemoryConflictType;
  detectedAt: string;
  explanation: string;
  id: string;
  memoryAId: string;
  memoryBId: string;
  projectId?: string;
  resolvedAt?: string;
  resolvedBy?: string;
  resolutionNotes?: string;
  severity: MemoryConflictSeverity;
  status: MemoryConflictStatus;
  teamId: string;
};

export type CreateMemoryConflictInput = PersistedMemoryConflict;

export type ListMemoryConflictsOptions = {
  conflictType?: MemoryConflictType;
  limit?: number;
  memoryId?: string;
  projectId?: string;
  severity?: MemoryConflictSeverity;
  status?: MemoryConflictStatus;
  teamId?: string;
};

export type UpdateMemoryConflictStatusInput = {
  id: string;
  resolvedAt?: string;
  resolvedBy?: string;
  resolutionNotes?: string;
  status: MemoryConflictStatus;
};

export type PersistedJobRun = {
  attempts: number;
  createdBy?: string;
  errorMessage?: string;
  finishedAt?: string;
  id: string;
  maxAttempts: number;
  memoryId?: string;
  metadata?: JsonMetadata;
  projectId?: string;
  queuedAt: string;
  skillId?: string;
  sourceArtifactId?: string;
  startedAt?: string;
  status: JobRunStatus;
  teamId: string;
  type: JobRunType;
};

export type CreateJobRunInput = PersistedJobRun;

export type ListJobRunsOptions = {
  limit?: number;
  memoryId?: string;
  projectId?: string;
  sourceArtifactId?: string;
  status?: JobRunStatus;
  teamId?: string;
  type?: JobRunType;
};

export type UpdateJobRunStatusInput = {
  attempts?: number;
  errorMessage?: string;
  finishedAt?: string;
  id: string;
  metadata?: JsonMetadata;
  startedAt?: string;
  status: JobRunStatus;
};

export type PersistedMemory = {
  body: string;
  confidence?: MemoryConfidence;
  createdAt: string;
  createdBy: string;
  expiresAt?: string;
  id: string;
  projectId?: string;
  reviewedAt?: string;
  reviewedBy?: string;
  reviewNotes?: string;
  sourceArtifactId?: string;
  sourceSpan?: string;
  status: MemoryStatus;
  summary: string;
  supersedesMemoryId?: string;
  teamId: string;
  title: string;
  type: MemoryType;
  updatedAt: string;
  visibility: MemoryVisibility;
};

export type CreateMemoryInput = PersistedMemory;

export type CreateMemoryCandidateInput = Omit<CreateMemoryInput, "status"> & {
  status?: Extract<MemoryStatus, "draft">;
};

export type ListMemoriesOptions = {
  limit?: number;
  projectId?: string;
  status?: MemoryStatus;
  teamId?: string;
  type?: MemoryType;
  updatedAfter?: string;
  visibility?: MemoryVisibility;
};

export type UpdateMemoryStatusInput = {
  id: string;
  reviewedAt?: string;
  reviewedBy?: string;
  reviewNotes?: string;
  status: MemoryStatus;
  updatedAt: string;
};

export type UpdateMemoryCandidateInput = {
  body: string;
  confidence?: MemoryConfidence;
  id: string;
  reviewNotes?: string;
  summary: string;
  title: string;
  type: MemoryType;
  updatedAt: string;
  visibility: MemoryVisibility;
};

export type PersistedMemoryChunk = {
  chunkIndex: number;
  chunkText: string;
  createdAt: string;
  id: string;
  memoryId: string;
  memoryStatus: MemoryStatus;
  memoryType: MemoryType;
  projectId?: string;
  teamId: string;
  tokenCount?: number;
  updatedAt: string;
};

export type CreateMemoryChunkInput = PersistedMemoryChunk;

export type ListMemoryChunksOptions = {
  memoryId: string;
};

export type SearchMemoryChunksLexicalOptions = {
  limit?: number;
  memoryStatus?: MemoryStatus;
  memoryStatuses?: ReadonlyArray<MemoryStatus>;
  memoryTypes?: ReadonlyArray<MemoryType>;
  projectId?: string;
  projectIds?: ReadonlyArray<string>;
  teamId: string;
  updatedAfter?: string;
};

export type LexicalMemoryChunkResult = PersistedMemoryChunk & {
  lexicalScore: number;
};

export type MemoryChunkVectorEmbedding = Float32Array | ReadonlyArray<number>;

export type PersistedMemoryChunkVector = {
  chunkId: string;
  embeddingDimension: number;
  embeddingModel: string;
  projectId?: string;
  teamId: string;
  vectorCreatedAt: string;
};

export type CreateMemoryChunkVectorInput = PersistedMemoryChunkVector & {
  embedding: MemoryChunkVectorEmbedding;
};

export type SearchMemoryChunksVectorOptions = {
  embeddingModel: string;
  limit?: number;
  memoryStatus?: MemoryStatus;
  memoryStatuses?: ReadonlyArray<MemoryStatus>;
  memoryTypes?: ReadonlyArray<MemoryType>;
  projectId?: string;
  projectIds?: ReadonlyArray<string>;
  teamId: string;
  updatedAfter?: string;
};

export type VectorMemoryChunkResult = PersistedMemoryChunk &
  PersistedMemoryChunkVector & {
    distance: number;
  };
