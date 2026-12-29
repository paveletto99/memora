import { InternalError } from "@memora/core/domain";
import type { ValidationError } from "@memora/core/domain";
import { Context, Effect, Layer } from "effect";
import { DEFAULT_DENSE_LIMIT, DEFAULT_LEXICAL_LIMIT, DEFAULT_RRF_K } from "./const.js";
import { RetrievalError } from "./errors.js";
import { requireNonEmptyString, requirePositiveInteger, runHybridSearch, runPipelineAsPromise } from "./pipeline.js";
import type {
  FusedSearchHit,
  MemorySearchService,
  MemorySearchServiceDependencies,
  MemorySearchServiceOptions,
  SearchMemoriesRequest,
  SearchMemoryResult,
} from "./types.js";

export type MemorySearchShape = {
  readonly searchMemories: (
    input: SearchMemoriesRequest,
  ) => Effect.Effect<ReadonlyArray<SearchMemoryResult>, ValidationError | RetrievalError>;
};

/** Ranked memory search (lexical and dense retrieval fused with weighted RRF) for the GraphQL API. */
export class MemorySearch extends Context.Service<MemorySearch, MemorySearchShape>()(
  "@memora/retrieval/MemorySearch",
) {}

export function memorySearchLayer(
  dependencies: MemorySearchServiceDependencies,
  options: MemorySearchServiceOptions = {},
): Layer.Layer<MemorySearch> {
  return Layer.sync(MemorySearch, () => makeMemorySearch(dependencies, options));
}

/** Promise facade over MemorySearch for callers that do not run Effect yet. */
export function createHybridMemorySearchService(
  dependencies: MemorySearchServiceDependencies,
  options: MemorySearchServiceOptions = {},
): MemorySearchService {
  const search = makeMemorySearch(dependencies, options);

  return {
    searchMemories: (input) => runPipelineAsPromise(search.searchMemories(input)),
  };
}

function makeMemorySearch(
  dependencies: MemorySearchServiceDependencies,
  options: MemorySearchServiceOptions,
): MemorySearchShape {
  const searchMemories = Effect.fn("MemorySearch.searchMemories")(function* (input: SearchMemoriesRequest) {
    yield* validateSearchMemoriesRequest(input);

    // Draft and rejected memory is never indexed, so there is nothing to search.
    if (input.status && input.status !== "approved" && input.status !== "deprecated") {
      return [];
    }

    const { fusedResults } = yield* runHybridSearch(dependencies, {
      denseLimit: options.denseLimit ?? Math.max(input.limit, DEFAULT_DENSE_LIMIT),
      includeDeprecated: input.status === "deprecated",
      lexicalLimit: options.lexicalLimit ?? Math.max(input.limit, DEFAULT_LEXICAL_LIMIT),
      memoryTypes: input.memoryTypes,
      query: input.query,
      rrfK: options.rrfK ?? DEFAULT_RRF_K,
      scope: input.scope,
      updatedAfter: input.updatedAfter,
    });

    return yield* toSearchMemoryResults(fusedResults.slice(0, input.limit));
  });

  return MemorySearch.of({ searchMemories });
}

const validateSearchMemoriesRequest = Effect.fnUntraced(function* (input: SearchMemoriesRequest) {
  yield* requireNonEmptyString(input.query, "query");
  yield* requireNonEmptyString(input.scope.teamId, "scope.teamId");
  yield* requirePositiveInteger(input.limit, "limit");

  for (const projectId of input.scope.projectIds ?? []) {
    yield* requireNonEmptyString(projectId, "scope.projectIds");
  }

  if (input.scope.userId) {
    yield* requireNonEmptyString(input.scope.userId, "scope.userId");
  }

  for (const memoryType of input.memoryTypes ?? []) {
    yield* requireNonEmptyString(memoryType, "memoryTypes");
  }

  if (input.updatedAfter) {
    yield* requireNonEmptyString(input.updatedAfter, "updatedAfter");
  }
});

function toSearchMemoryResults(
  hits: ReadonlyArray<FusedSearchHit>,
): Effect.Effect<Array<SearchMemoryResult>, RetrievalError> {
  const results: Array<SearchMemoryResult> = [];

  for (const [index, hit] of hits.entries()) {
    // The fusion engine must carry each hit's memoryId through from the retrievers.
    if (!hit.memoryId) {
      return Effect.fail(
        new RetrievalError({
          cause: new InternalError({
            message: "Fused search hit must include memoryId before memory search results can be returned.",
          }),
          stage: "fusion",
        }),
      );
    }

    results.push({
      chunkId: hit.chunkId ?? hit.id,
      memoryId: hit.memoryId,
      rank: index + 1,
      score: hit.score,
      source: getSearchResultSource(hit),
    });
  }

  return Effect.succeed(results);
}

function getSearchResultSource(hit: FusedSearchHit): SearchMemoryResult["source"] {
  if (hit.lexicalRank !== undefined && hit.denseRank !== undefined) {
    return "hybrid";
  }

  return hit.denseRank !== undefined ? "dense" : "lexical";
}
