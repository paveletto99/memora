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
  tags: Array<string>;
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
  memoryTypes?: Array<MemoryType>;
  projectIds?: Array<string>;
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
  conflicts: Array<MemoryConflict>;
  memories: Array<RetrievedMemory>;
  omitted: {
    duplicate: number;
    lowScore: number;
    stale: number;
    unauthorized: number;
  };
  promptHints: Array<string>;
  query: string;
  scope: {
    projectIds?: Array<string>;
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
  projectIds?: Array<string>;
  teamId: string;
  userId?: string;
};

export type QueryFeatures = {
  codeSymbols: Array<string>;
  desiredMemoryTypes?: Array<MemoryType>;
  entities: Array<string>;
  exactTerms: Array<string>;
  exactnessScore: number;
  intent: RetrievalIntent;
  issueIds: Array<string>;
  projectHints: Array<string>;
  quotedTerms: Array<string>;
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
  score?: number;
};

export type RankedListName = "lexical" | "dense";

export type RankedList = {
  items: ReadonlyArray<RankedItem>;
  name: RankedListName;
  weight: number;
};

export type LexicalSearchRequest = {
  includeDeprecated?: boolean;
  limit: number;
  memoryTypes?: Array<MemoryType>;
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

export type LexicalMemoryChunkSearchOptions = {
  limit?: number;
  memoryStatus?: MemoryStatus;
  memoryStatuses?: ReadonlyArray<MemoryStatus>;
  memoryTypes?: ReadonlyArray<MemoryType>;
  projectId?: string;
  projectIds?: ReadonlyArray<string>;
  teamId: string;
  updatedAfter?: string;
};

export type LexicalMemoryChunkSearchResult = {
  id: string;
  lexicalScore: number;
  memoryId: string;
};

export type LexicalMemoryChunkSearchRepository = {
  searchMemoryChunksLexical(
    query: string,
    options: LexicalMemoryChunkSearchOptions,
  ): ReadonlyArray<LexicalMemoryChunkSearchResult>;
};

export type DenseSearchHit = {
  chunkId: string;
  distance?: number;
  memoryId: string;
  rank: number;
  score: number;
};

export type DenseEmbedding = Float32Array | ReadonlyArray<number>;

export type DenseEmbeddingRequest = {
  embeddingModel: string;
  query: string;
};

export type DenseEmbeddingProvider = {
  embedQuery(input: DenseEmbeddingRequest): DenseEmbedding | Promise<DenseEmbedding>;
};

export type DenseMemoryChunkVectorSearchOptions = {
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

export type DenseMemoryChunkVectorSearchResult = {
  chunkId?: string;
  distance?: number;
  id?: string;
  memoryId: string;
  score?: number;
};

export type DenseMemoryChunkVectorSearchRepository = {
  searchMemoryChunksVector(
    queryEmbedding: DenseEmbedding,
    options: DenseMemoryChunkVectorSearchOptions,
  ): ReadonlyArray<DenseMemoryChunkVectorSearchResult>;
};

export type DenseRetrieverOptions = {
  defaultEmbeddingModel?: string;
};

export type FusedSearchHit = {
  chunkId?: string;
  denseRank?: number;
  denseScore?: number;
  id: string;
  lexicalRank?: number;
  lexicalScore?: number;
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
  denseResultIds: Array<string>;
  fusedResultIds: Array<string>;
  lexicalResultIds: Array<string>;
  omitted: ContextPacket["omitted"];
};

export type SearchMemoriesRequest = {
  limit: number;
  memoryTypes?: Array<MemoryType>;
  projectIds?: Array<string>;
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

export type CandidateHydrationMemoryRepository = {
  getMemoryById(id: string): Memory | null | Promise<Memory | null>;
};

export type CandidateHydrationChunk = {
  chunkText: string;
  id: string;
  memoryId: string;
};

export type CandidateHydrationChunkRepository = {
  listMemoryChunksByMemoryId(input: {
    memoryId: string;
  }): ReadonlyArray<CandidateHydrationChunk> | Promise<ReadonlyArray<CandidateHydrationChunk>>;
};

export type CandidateHydrationDependencies = {
  chunks: CandidateHydrationChunkRepository;
  memories: CandidateHydrationMemoryRepository;
};

export type DeduplicateByMemoryOptions = {
  maxChunksPerMemory?: number;
  maxTotalChunks?: number;
};

export type ConflictDetectionInput = HydratedRetrievalCandidate | RetrievedMemory;

export type ConflictDetectionOptions = {
  staleUpdatedBefore?: string;
  now?: string;
};

export type RetrievalDiagnosticsInput = {
  denseResults: ReadonlyArray<DenseSearchHit>;
  fusedResults: ReadonlyArray<FusedSearchHit>;
  lexicalResults: ReadonlyArray<LexicalSearchHit>;
  omitted?: Partial<ContextPacket["omitted"]>;
};

export type RetrievalEvaluationItem = {
  id: string;
  relevance?: number;
};

export type RetrievalEvaluationOptions = {
  k?: number;
  relevantIds: ReadonlyArray<string>;
};

export type RetrievalEvaluationMetrics = {
  duplicateRate: number;
  meanReciprocalRank: number;
  ndcgAtK: number;
  precisionAtK: number;
  recallAtK: number;
};

export type RetrievalContextBuilderInput = {
  candidates: ReadonlyArray<HydratedRetrievalCandidate>;
  conflicts: ReadonlyArray<MemoryConflict>;
  diagnostics: RetrievalDiagnostics;
  features: QueryFeatures;
  includeDeprecated?: boolean;
  query: string;
  scope: RetrievalScope;
};

export type RetrievalContextBuilder = (
  input: RetrievalContextBuilderInput,
) => RetrievalResult | Promise<RetrievalResult>;

export type MemoryRetrievalServiceDependencies = {
  candidateFilter?: RetrievalCandidateFilter;
  conflictDetector: MemoryConflictDetector;
  contextBuilder: RetrievalContextBuilder;
  deduper: MemoryDeduper;
  denseRetriever: DenseRetriever;
  fusionEngine: RankFusionEngine;
  hydrator: CandidateHydrator;
  lexicalRetriever: LexicalRetriever;
  queryAnalyzer: QueryAnalyzer;
  reranker: CandidateReranker;
  weightChooser: RetrievalWeightChooser;
  traceRecorder?: RetrievalTraceRecorder;
};

export type MemoryRetrievalServiceOptions = {
  denseLimit?: number;
  hydrationLimit?: number;
  lexicalLimit?: number;
  rrfK?: number;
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
  searchLexically(input: LexicalSearchRequest): Promise<ReadonlyArray<LexicalSearchHit>>;
}

export interface DenseRetriever {
  searchDensely(input: DenseSearchRequest): Promise<ReadonlyArray<DenseSearchHit>>;
}

export interface RankFusionEngine {
  fuse(
    rankedLists: ReadonlyArray<RankedList>,
    options?: { k?: number },
  ): Promise<ReadonlyArray<FusedSearchHit>> | ReadonlyArray<FusedSearchHit>;
}

export interface CandidateHydrator {
  hydrateCandidates(
    input: ReadonlyArray<FusedSearchHit>,
    options?: { limit?: number },
  ): Promise<ReadonlyArray<HydratedRetrievalCandidate>>;
}

export type RetrievalCandidateFilterInput = {
  includeDeprecated?: boolean;
  memoryTypes?: ReadonlyArray<MemoryType>;
  query: string;
  scope: RetrievalScope;
  updatedAfter?: string;
};

export type RetrievalCandidateFilterResult = {
  candidates: ReadonlyArray<HydratedRetrievalCandidate>;
  omitted?: Partial<ContextPacket["omitted"]>;
};

export interface RetrievalCandidateFilter {
  filterCandidates(
    candidates: ReadonlyArray<HydratedRetrievalCandidate>,
    input: RetrievalCandidateFilterInput,
  ): Promise<RetrievalCandidateFilterResult> | RetrievalCandidateFilterResult;
}

export type RetrievalTraceRecorderInput = {
  diagnostics: RetrievalDiagnostics;
  features: QueryFeatures;
  query: string;
  result: RetrievalResult;
  scope: RetrievalScope;
  weights: RetrievalWeights;
};

export interface RetrievalTraceRecorder {
  recordRetrievalTrace(input: RetrievalTraceRecorderInput): Promise<void> | void;
}

export interface CandidateReranker {
  rerank(
    query: string,
    candidates: ReadonlyArray<HydratedRetrievalCandidate>,
    features: QueryFeatures,
  ): Promise<ReadonlyArray<HydratedRetrievalCandidate>>;
}

export interface MemoryDeduper {
  dedupeByMemory(
    candidates: ReadonlyArray<HydratedRetrievalCandidate>,
    options?: DeduplicateByMemoryOptions,
  ): Promise<ReadonlyArray<HydratedRetrievalCandidate>> | ReadonlyArray<HydratedRetrievalCandidate>;
}

export interface MemoryConflictDetector {
  detectConflicts(
    memories: ReadonlyArray<ConflictDetectionInput>,
    options?: ConflictDetectionOptions,
  ): Promise<ReadonlyArray<MemoryConflict>> | ReadonlyArray<MemoryConflict>;
}

export interface MemoryRetrievalService {
  retrieveMemory(input: RetrievalRequest): Promise<RetrievalResult>;
}

export type MemorySearchServiceDependencies = {
  denseRetriever: DenseRetriever;
  fusionEngine: RankFusionEngine;
  lexicalRetriever: LexicalRetriever;
  queryAnalyzer: QueryAnalyzer;
  weightChooser: RetrievalWeightChooser;
};

export type MemorySearchServiceOptions = {
  denseLimit?: number;
  lexicalLimit?: number;
  rrfK?: number;
};

export interface MemorySearchService {
  searchMemories(input: SearchMemoriesRequest): Promise<ReadonlyArray<SearchMemoryResult>>;
}
