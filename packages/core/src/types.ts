export type SourceType = "llm_thread" | "markdown" | "document" | "manual_note";

// Artifacts are source material. They should not automatically become retrievable memory.
export type MemoryArtifact = {
  id: string;
  sourceType: SourceType;
  title: string;
  rawTextPath: string;
  createdBy: string;
  teamId: string;
  projectId?: string;
  createdAt: string;
};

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

  tags: string[];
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
  projectIds?: string[];

  memoryTypes?: Memory["type"][];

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
    projectIds?: string[];
  };

  memories: RetrievedMemory[];

  conflicts: MemoryConflict[];

  omitted: {
    lowScore: number;
    unauthorized: number;
    stale: number;
    duplicate: number;
  };

  promptHints: string[];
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
