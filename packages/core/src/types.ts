type SourceType = "llm_thread" | "markdown" | "document" | "manual_note";

// Artifacts are source material. They should not automatically become retrievable memory.
type MemoryArtifact = {
  id: string;
  sourceType: SourceType;
  title: string;
  rawTextPath: string;
  createdBy: string;
  teamId: string;
  projectId?: string;
  createdAt: string;
};

type MemoryTypes =
  | "decision"
  | "procedure"
  | "project_fact"
  | "coding_convention"
  | "failure_lesson"
  | "prompt_pattern"
  | "skill_candidate"
  | "open_question";
type MemoryStatus = "draft" | "approved" | "deprecated" | "rejected";

type Memory = {
  id: string;
  type: MemoryTypes;

  title: string;
  summary: string;
  body: string;

  teamId: string;
  projectId?: string;

  sourceArtifactId?: string;
  sourceSpan?: string;

  visibility: "private" | "team" | "org";
  status: MemoryStatus;

  confidence: "low" | "medium" | "high";

  supersedesMemoryId?: string;
  expiresAt?: string;

  createdBy: string;
  createdAt: string;
  updatedAt: string;

  tags: string[];
};

type MemoryChunk = {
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

type RetrieveMemoryInput = {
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

type RetrieveMemoryOutput = ContextPacket;

type ContextPacket = {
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

type RetrievedMemory = {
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

type MemoryConflict = {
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
