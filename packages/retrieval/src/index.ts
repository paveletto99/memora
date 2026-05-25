export type MemoryType =
  | "decision"
  | "procedure"
  | "project_fact"
  | "coding_convention"
  | "failure_lesson"
  | "prompt_pattern"
  | "skill_candidate"
  | "open_question";

export type MemoryStatus = "draft" | "approved" | "deprecated" | "rejected";

export type MemoryVisibility = "private" | "team" | "org";

export type MemoryConfidence = "low" | "medium" | "high";

export type Memory = {
  body: string;
  confidence: MemoryConfidence;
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
  tags: string[];
  teamId: string;
  title: string;
  type: MemoryType;
  updatedAt: string;
  visibility: MemoryVisibility;
};

export type RetrieveMemoryInput = {
  freshness?: {
    includeDeprecated?: boolean;
    updatedAfter?: string;
  };
  maxItems?: number;
  memoryTypes?: MemoryType[];
  projectIds?: string[];
  query: string;
  teamId: string;
};

export type RetrievedMemory = {
  chunkId: string;
  confidence: MemoryConfidence;
  id: string;
  memoryId: string;
  relevantExcerpt: string;
  retrievalSignals: {
    denseRank?: number;
    denseScore?: number;
    lexicalRank?: number;
    lexicalScore?: number;
    rerankScore?: number;
    rrfScore: number;
  };
  source: {
    artifactId?: string;
    sourceSpan?: string;
  };
  status: "approved" | "deprecated";
  summary: string;
  title: string;
  type: MemoryType;
  updatedAt: string;
};

export type MemoryConflict = {
  conflictType:
    | "contradictory_decision"
    | "superseded_memory"
    | "scope_mismatch"
    | "stale_memory"
    | "ambiguous_guidance";
  explanation: string;
  id: string;
  memoryAId: string;
  memoryBId: string;
  severity: "low" | "medium" | "high";
};

export type ContextPacket = {
  conflicts: MemoryConflict[];
  memories: RetrievedMemory[];
  omitted: {
    duplicate: number;
    lowScore: number;
    stale: number;
    unauthorized: number;
  };
  promptHints: string[];
  query: string;
  scope: {
    projectIds?: string[];
    teamId: string;
  };
};

export type RetrievalIntent =
  | "exact_lookup"
  | "conceptual_lookup"
  | "debugging"
  | "decision_recall"
  | "procedure_lookup"
  | "skill_generation"
  | "conflict_check";

export type RetrievalScope = {
  projectIds?: string[];
  teamId: string;
  userId?: string;
};

export type QueryFeatures = {
  codeSymbols: string[];
  desiredMemoryTypes?: MemoryType[];
  entities: string[];
  exactTerms: string[];
  exactnessScore: number;
  intent: RetrievalIntent;
  issueIds: string[];
  projectHints: string[];
  quotedTerms: string[];
  semanticScore: number;
};

export type RetrievalWeights = {
  dense: number;
  lexical: number;
};

export type RankedItem = {
  chunkId?: string;
  id: string;
  memoryId?: string;
};

export type RankedListName = "lexical" | "dense";

export type RankedList = {
  items: readonly RankedItem[];
  name: RankedListName;
  weight: number;
};

export type LexicalSearchRequest = {
  includeDeprecated?: boolean;
  limit: number;
  memoryTypes?: MemoryType[];
  query: string;
  scope: RetrievalScope;
  updatedAfter?: string;
};

export type DenseSearchRequest = LexicalSearchRequest & {
  embeddingModel?: string;
};

export type LexicalSearchHit = {
  chunkId: string;
  memoryId: string;
  rank: number;
  score: number;
};

export type DenseSearchHit = {
  chunkId: string;
  distance?: number;
  memoryId: string;
  rank: number;
  score: number;
};

export type FusedSearchHit = {
  chunkId?: string;
  denseRank?: number;
  id: string;
  lexicalRank?: number;
  memoryId?: string;
  score: number;
};

export type HydratedRetrievalCandidate = {
  chunkId: string;
  memory: Memory;
  relevantExcerpt: string;
  retrievalSignals: RetrievedMemory["retrievalSignals"];
};

export type RetrievalDiagnostics = {
  denseResultIds: string[];
  fusedResultIds: string[];
  lexicalResultIds: string[];
  omitted: ContextPacket["omitted"];
};

export type SearchMemoriesRequest = {
  limit: number;
  memoryTypes?: MemoryType[];
  projectIds?: string[];
  query: string;
  scope: RetrievalScope;
  status?: MemoryStatus;
  updatedAfter?: string;
  visibility?: MemoryVisibility;
};

export type SearchMemoryResult = {
  chunkId?: string;
  memoryId: string;
  rank: number;
  score?: number;
  source: "lexical" | "dense" | "hybrid" | "reranked";
};

export type RetrievalRequest = RetrieveMemoryInput & {
  scope?: RetrievalScope;
  userId?: string;
};

export type RetrievalResult = ContextPacket;

export interface QueryAnalyzer {
  analyzeQuery(query: string): QueryFeatures;
}

export interface RetrievalWeightChooser {
  chooseWeights(features: QueryFeatures): RetrievalWeights;
}

export interface LexicalRetriever {
  searchLexically(input: LexicalSearchRequest): Promise<readonly LexicalSearchHit[]>;
}

export interface DenseRetriever {
  searchDensely(input: DenseSearchRequest): Promise<readonly DenseSearchHit[]>;
}

export interface RankFusionEngine {
  fuse(
    rankedLists: readonly RankedList[],
    options?: { k?: number },
  ): Promise<readonly FusedSearchHit[]> | readonly FusedSearchHit[];
}

export interface CandidateHydrator {
  hydrateCandidates(
    input: readonly FusedSearchHit[],
    options?: { limit?: number },
  ): Promise<readonly HydratedRetrievalCandidate[]>;
}

export interface CandidateReranker {
  rerank(
    query: string,
    candidates: readonly HydratedRetrievalCandidate[],
    features: QueryFeatures,
  ): Promise<readonly HydratedRetrievalCandidate[]>;
}

export interface MemoryDeduper {
  dedupeByMemory(
    candidates: readonly HydratedRetrievalCandidate[],
  ): Promise<readonly HydratedRetrievalCandidate[]> | readonly HydratedRetrievalCandidate[];
}

export interface MemoryConflictDetector {
  detectConflicts(memories: readonly RetrievedMemory[]): Promise<readonly MemoryConflict[]> | readonly MemoryConflict[];
}

export interface MemoryRetrievalService {
  retrieveMemory(input: RetrievalRequest): Promise<RetrievalResult>;
}

export interface MemorySearchService {
  searchMemories(input: SearchMemoriesRequest): Promise<readonly SearchMemoryResult[]>;
}
