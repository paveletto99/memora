export type MemoryType =
  | "decision"
  | "procedure"
  | "project_fact"
  | "coding_convention"
  | "failure_lesson"
  | "prompt_pattern"
  | "skill_candidate"
  | "open_question";
export type MemoryTypes = MemoryType;
export type MemoryStatus = "draft" | "approved" | "deprecated" | "rejected";
export type MemoryVisibility = "private" | "team" | "org";
export type MemoryConfidence = "low" | "medium" | "high";

export type MemoryArtifactSourceType = "llm_thread" | "markdown" | "document" | "manual_note";
export type SourceType = MemoryArtifactSourceType;

// Artifacts are source material. They should not automatically become retrievable memory.
export type MemoryArtifact = {
  id: string;
  sourceType: MemoryArtifactSourceType;
  title: string;
  rawTextPath: string;
  contentHash?: string;
  createdBy: string;
  teamId: string;
  projectId?: string;
  suggestedVisibility: MemoryVisibility;
  createdAt: string;
  updatedAt: string;
};

export type Memory = {
  id: string;
  type: MemoryType;

  title: string;
  summary: string;
  body: string;

  teamId: string;
  projectId?: string;

  sourceArtifactId?: string;
  sourceSpan?: string;

  visibility: MemoryVisibility;
  status: MemoryStatus;

  confidence: MemoryConfidence;

  supersedesMemoryId?: string;
  expiresAt?: string;

  createdBy: string;
  createdAt: string;
  updatedAt: string;

  tags: Array<string>;
};

export type MemoryChunk = {
  id: string;
  memoryId: string;

  teamId: string;
  projectId?: string;

  chunkText: string;
  chunkIndex: number;

  memoryType: Memory["type"];
  memoryStatus: Memory["status"];

  tokenCount: number;

  createdAt: string;
  updatedAt: string;
};

export type RetrieveMemoryInput = {
  query: string;

  teamId: string;
  projectIds?: Array<string>;

  memoryTypes?: Array<Memory["type"]>;

  maxItems?: number;

  freshness?: {
    updatedAfter?: string;
    includeDeprecated?: boolean;
  };
};

export type RetrieveMemoryOutput = ContextPacket;

export type ContextPacket = {
  query: string;

  scope: {
    teamId: string;
    projectIds?: Array<string>;
  };

  memories: Array<RetrievedMemory>;

  conflicts: Array<MemoryConflict>;

  omitted: {
    lowScore: number;
    unauthorized: number;
    stale: number;
    duplicate: number;
  };

  promptHints: Array<string>;
};

export type RetrievedMemory = {
  id: string;
  memoryId: string;
  chunkId: string;

  type: Memory["type"];

  title: string;
  summary: string;
  relevantExcerpt: string;

  source: {
    artifactId?: string;
    sourceSpan?: string;
  };

  confidence: "low" | "medium" | "high";
  status: "approved" | "deprecated";

  updatedAt: string;

  retrievalSignals: {
    lexicalRank?: number;
    lexicalScore?: number;

    denseRank?: number;
    denseScore?: number;

    rrfScore: number;
    rerankScore?: number;
  };
};

export type MemoryConflict = {
  id: string;

  memoryAId: string;
  memoryBId: string;

  conflictType:
    | "contradictory_decision"
    | "superseded_memory"
    | "scope_mismatch"
    | "stale_memory"
    | "ambiguous_guidance";

  severity: "low" | "medium" | "high";

  explanation: string;
};

export type SkillStatus = "draft" | "approved" | "deprecated" | "rejected";

export type Skill = {
  id: string;
  name: string;
  version: string;
  description: string;
  promptTemplate: string;
  requiredTools: Array<string>;
  sourceMemoryIds: Array<string>;
  ownerTeamId: string;
  projectId?: string;
  status: SkillStatus;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  approvedBy?: string;
  approvedAt?: string;
  deprecatedAt?: string;
};

export type AuditAction =
  | "memory_artifact_created"
  | "memory_candidate_created"
  | "memory_candidate_approved"
  | "memory_candidate_rejected"
  | "memory_deprecated"
  | "memory_visibility_changed"
  | "skill_candidate_created"
  | "skill_approved"
  | "skill_rejected"
  | "skill_deprecated"
  | "retrieval_trace_created"
  | "job_run_created"
  | "job_run_updated";

export type AuditTargetType = "memory_artifact" | "memory" | "skill" | "retrieval_trace" | "job_run";

export type AuditEvent = {
  id: string;
  action: AuditAction;
  targetType: AuditTargetType;
  targetId: string;
  actorUserId: string;
  teamId: string;
  projectId?: string;
  createdAt: string;
  metadata?: Record<string, unknown>;
};

export type RetrievalTrace = {
  id: string;
  query: string;
  callerUserId: string;
  teamId: string;
  projectIds?: Array<string>;
  lexicalResultIds: Array<string>;
  denseResultIds: Array<string>;
  fusedResultIds: Array<string>;
  finalMemoryIds: Array<string>;
  omitted: ContextPacket["omitted"];
  createdAt: string;
};

export type JobRunType =
  | "artifact_ingestion"
  | "memory_candidate_extraction"
  | "memory_chunking"
  | "embedding_generation"
  | "lexical_indexing"
  | "vector_indexing"
  | "conflict_detection"
  | "retrieval_evaluation"
  | "skill_candidate_generation";

export type JobRunStatus = "queued" | "running" | "succeeded" | "failed" | "canceled";

export type JobRun = {
  id: string;
  type: JobRunType;
  status: JobRunStatus;
  teamId: string;
  projectId?: string;
  sourceArtifactId?: string;
  memoryId?: string;
  skillId?: string;
  createdBy?: string;
  queuedAt: string;
  startedAt?: string;
  finishedAt?: string;
  attempts: number;
  maxAttempts: number;
  errorMessage?: string;
  metadata?: Record<string, unknown>;
};
