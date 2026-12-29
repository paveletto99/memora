import type { Schema } from "effect";
import type {
  AuditAction,
  AuditTargetType,
  JobRunStatus,
  JobRunType,
  MemoryArtifactSourceType,
  MemoryConfidence,
  MemoryConflictSeverity,
  MemoryConflictType,
  MemoryStatus,
  MemoryType,
  MemoryVisibility,
  RetrievedMemoryStatus,
  SkillStatus,
} from "./vocabulary.js";

export type MemoryTypes = MemoryType;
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

  confidence: MemoryConfidence;
  status: RetrievedMemoryStatus;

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

  conflictType: MemoryConflictType;

  severity: MemoryConflictSeverity;

  explanation: string;
};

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

export type AuditEvent = {
  id: string;
  action: AuditAction;
  targetType: AuditTargetType;
  targetId: string;
  actorUserId: string;
  teamId: string;
  projectId?: string;
  createdAt: string;
  metadata?: Schema.JsonObject;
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
  metadata?: Schema.JsonObject;
};
