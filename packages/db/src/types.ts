export type MemoryType =
  | "decision"
  | "procedure"
  | "project_fact"
  | "coding_convention"
  | "failure_lesson"
  | "prompt_pattern"
  | "skill_candidate"
  | "open_question";

export type MemoryVisibility = "private" | "team" | "org";

export type MemoryStatus = "draft" | "approved" | "deprecated" | "rejected";

export type MemoryConfidence = "low" | "medium" | "high";

export type MemoryArtifactSourceType = "llm_thread" | "markdown" | "document" | "manual_note";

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

export type PersistedMemory = {
  body: string;
  confidence?: MemoryConfidence;
  createdAt: string;
  createdBy: string;
  expiresAt?: string;
  id: string;
  projectId?: string;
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
  status: MemoryStatus;
  updatedAt: string;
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
  memoryStatuses?: readonly MemoryStatus[];
  memoryTypes?: readonly MemoryType[];
  projectId?: string;
  projectIds?: readonly string[];
  teamId: string;
  updatedAfter?: string;
};

export type LexicalMemoryChunkResult = PersistedMemoryChunk & {
  lexicalScore: number;
};

export type MemoryChunkVectorEmbedding = Float32Array | readonly number[];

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
  memoryStatuses?: readonly MemoryStatus[];
  memoryTypes?: readonly MemoryType[];
  projectId?: string;
  projectIds?: readonly string[];
  teamId: string;
  updatedAfter?: string;
};

export type VectorMemoryChunkResult = PersistedMemoryChunk &
  PersistedMemoryChunkVector & {
    distance: number;
  };
