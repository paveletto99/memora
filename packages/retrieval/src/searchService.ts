import { DEFAULT_DENSE_LIMIT, DEFAULT_LEXICAL_LIMIT, DEFAULT_RRF_K } from "./const.js";
import type {
  DenseSearchHit,
  FusedSearchHit,
  LexicalSearchHit,
  MemorySearchService,
  MemorySearchServiceDependencies,
  MemorySearchServiceOptions,
  RankedItem,
  RankedList,
  RetrievalScope,
  SearchMemoriesRequest,
  SearchMemoryResult,
} from "./types.js";

export function createHybridMemorySearchService(
  dependencies: MemorySearchServiceDependencies,
  options: MemorySearchServiceOptions = {},
): MemorySearchService {
  return {
    async searchMemories(input: SearchMemoriesRequest): Promise<ReadonlyArray<SearchMemoryResult>> {
      validateSearchMemoriesRequest(input);

      if (input.status && input.status !== "approved" && input.status !== "deprecated") {
        return [];
      }

      const features = dependencies.queryAnalyzer.analyzeQuery(input.query);
      const weights = dependencies.weightChooser.chooseWeights(features);
      const includeDeprecated = input.status === "deprecated";

      const [lexicalResults, denseResults] = await Promise.all([
        dependencies.lexicalRetriever.searchLexically({
          includeDeprecated,
          limit: options.lexicalLimit ?? Math.max(input.limit, DEFAULT_LEXICAL_LIMIT),
          memoryTypes: input.memoryTypes,
          query: input.query,
          scope: input.scope,
          updatedAfter: input.updatedAfter,
        }),
        dependencies.denseRetriever.searchDensely({
          includeDeprecated,
          limit: options.denseLimit ?? Math.max(input.limit, DEFAULT_DENSE_LIMIT),
          memoryTypes: input.memoryTypes,
          query: input.query,
          scope: input.scope,
          updatedAfter: input.updatedAfter,
        }),
      ]);

      const fusedResults = await dependencies.fusionEngine.fuse(
        createRankedLists(lexicalResults, denseResults, weights),
        { k: options.rrfK ?? DEFAULT_RRF_K },
      );

      return fusedResults.slice(0, input.limit).map(toSearchMemoryResult);
    },
  };
}

function createRankedLists(
  lexicalResults: ReadonlyArray<LexicalSearchHit>,
  denseResults: ReadonlyArray<DenseSearchHit>,
  weights: { dense: number; lexical: number },
): ReadonlyArray<RankedList> {
  return [
    {
      items: lexicalResults.map(toRankedItem),
      name: "lexical",
      weight: weights.lexical,
    },
    {
      items: denseResults.map(toRankedItem),
      name: "dense",
      weight: weights.dense,
    },
  ];
}

function toRankedItem(result: LexicalSearchHit | DenseSearchHit): RankedItem {
  return {
    chunkId: result.chunkId,
    id: result.chunkId,
    memoryId: result.memoryId,
    score: result.score,
  };
}

function toSearchMemoryResult(hit: FusedSearchHit, index: number): SearchMemoryResult {
  if (!hit.memoryId) {
    throw new Error("Fused search hit must include memoryId before memory search results can be returned.");
  }

  return {
    chunkId: hit.chunkId ?? hit.id,
    memoryId: hit.memoryId,
    rank: index + 1,
    score: hit.score,
    source: getSearchResultSource(hit),
  };
}

function getSearchResultSource(hit: FusedSearchHit): SearchMemoryResult["source"] {
  if (hit.lexicalRank !== undefined && hit.denseRank !== undefined) {
    return "hybrid";
  }

  return hit.denseRank !== undefined ? "dense" : "lexical";
}

function validateSearchMemoriesRequest(input: SearchMemoriesRequest): void {
  assertNonEmptyString(input.query, "query");
  assertNonEmptyString(input.scope.teamId, "scope.teamId");
  normalizePositiveInteger(input.limit, "limit");
  validateScope(input.scope);

  input.memoryTypes?.forEach((memoryType) => {
    assertNonEmptyString(memoryType, "memoryTypes");
  });

  if (input.updatedAfter) {
    assertNonEmptyString(input.updatedAfter, "updatedAfter");
  }
}

function validateScope(scope: RetrievalScope): void {
  scope.projectIds?.forEach((projectId) => {
    assertNonEmptyString(projectId, "scope.projectIds");
  });

  if (scope.userId) {
    assertNonEmptyString(scope.userId, "scope.userId");
  }
}

function normalizePositiveInteger(value: number, fieldName: string): void {
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${fieldName} must be a positive integer.`);
  }
}

function assertNonEmptyString(value: string | undefined, fieldName: string): void {
  if (!value || value.trim().length === 0) {
    throw new Error(`${fieldName} must be a non-empty string.`);
  }
}
