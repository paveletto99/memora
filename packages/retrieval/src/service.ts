import { DEFAULT_DENSE_LIMIT, DEFAULT_HYDRATION_LIMIT, DEFAULT_LEXICAL_LIMIT, DEFAULT_RRF_K } from "./const.js";
import { createRetrievalDiagnostics } from "./diagnostics.js";
import type {
  DenseSearchHit,
  LexicalSearchHit,
  MemoryRetrievalService,
  MemoryRetrievalServiceDependencies,
  MemoryRetrievalServiceOptions,
  RankedItem,
  RankedList,
  RetrievalRequest,
  RetrievalResult,
  RetrievalScope,
} from "./types.js";

export function createMemoryRetrievalService(
  dependencies: MemoryRetrievalServiceDependencies,
  options: MemoryRetrievalServiceOptions = {},
): MemoryRetrievalService {
  return {
    async retrieveMemory(input: RetrievalRequest): Promise<RetrievalResult> {
      assertNonEmptyString(input.query, "query");

      const scope = normalizeRetrievalScope(input);
      const features = dependencies.queryAnalyzer.analyzeQuery(input.query);
      const weights = dependencies.weightChooser.chooseWeights(features);
      const lexicalLimit = options.lexicalLimit ?? DEFAULT_LEXICAL_LIMIT;
      const denseLimit = options.denseLimit ?? DEFAULT_DENSE_LIMIT;

      const [lexicalResults, denseResults] = await Promise.all([
        dependencies.lexicalRetriever.searchLexically({
          includeDeprecated: input.freshness?.includeDeprecated,
          limit: lexicalLimit,
          memoryTypes: input.memoryTypes,
          query: input.query,
          scope,
          updatedAfter: input.freshness?.updatedAfter,
        }),
        dependencies.denseRetriever.searchDensely({
          includeDeprecated: input.freshness?.includeDeprecated,
          limit: denseLimit,
          memoryTypes: input.memoryTypes,
          query: input.query,
          scope,
          updatedAfter: input.freshness?.updatedAfter,
        }),
      ]);

      const fusedResults = await dependencies.fusionEngine.fuse(
        createRankedLists(lexicalResults, denseResults, weights),
        { k: options.rrfK ?? DEFAULT_RRF_K },
      );
      const candidates = await dependencies.hydrator.hydrateCandidates(fusedResults, {
        limit: options.hydrationLimit ?? DEFAULT_HYDRATION_LIMIT,
      });
      const filtered = dependencies.candidateFilter
        ? await dependencies.candidateFilter.filterCandidates(candidates, {
            includeDeprecated: input.freshness?.includeDeprecated,
            memoryTypes: input.memoryTypes,
            query: input.query,
            scope,
            updatedAfter: input.freshness?.updatedAfter,
          })
        : { candidates };
      const reranked = await dependencies.reranker.rerank(input.query, filtered.candidates, features);
      const deduped = await dependencies.deduper.dedupeByMemory(reranked, {
        maxTotalChunks: input.maxItems,
      });
      const conflicts = await dependencies.conflictDetector.detectConflicts(deduped);
      const diagnostics = createRetrievalDiagnostics({
        denseResults,
        fusedResults,
        lexicalResults,
        omitted: {
          ...filtered.omitted,
          duplicate: (filtered.omitted?.duplicate ?? 0) + reranked.length - deduped.length,
        },
      });

      const result = await dependencies.contextBuilder({
        candidates: deduped,
        conflicts,
        diagnostics,
        features,
        includeDeprecated: input.freshness?.includeDeprecated,
        query: input.query,
        scope,
      });

      await dependencies.traceRecorder?.recordRetrievalTrace({
        diagnostics,
        features,
        query: input.query,
        result,
        scope,
        weights,
      });

      return result;
    },
  };
}

function normalizeRetrievalScope(input: RetrievalRequest): RetrievalScope {
  const scope: RetrievalScope = {
    projectIds: input.scope?.projectIds ?? input.projectIds,
    teamId: input.scope?.teamId ?? input.teamId,
    userId: input.scope?.userId ?? input.userId,
  };

  assertNonEmptyString(scope.teamId, "teamId");
  scope.projectIds?.forEach((projectId) => {
    assertNonEmptyString(projectId, "projectIds");
  });

  if (scope.userId) {
    assertNonEmptyString(scope.userId, "userId");
  }

  return scope;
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

function assertNonEmptyString(value: string | undefined, fieldName: string): void {
  if (!value || value.trim().length === 0) {
    throw new Error(`${fieldName} must be a non-empty string.`);
  }
}
