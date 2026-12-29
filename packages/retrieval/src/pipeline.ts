import { isMemoraError, ValidationError } from "@memora/core/domain";
import type { MemoraError } from "@memora/core/domain";
import { Effect } from "effect";
import { RetrievalError } from "./errors.js";
import type { RetrievalStage } from "./errors.js";
import type {
  DenseSearchHit,
  FusedSearchHit,
  LexicalSearchHit,
  MemorySearchServiceDependencies,
  MemoryType,
  QueryFeatures,
  RankedItem,
  RankedList,
  RetrievalScope,
  RetrievalWeights,
} from "./types.js";

// Building blocks shared by the retrieval services. Not exported from the package index.

export type HybridSearchRequest = {
  denseLimit: number;
  includeDeprecated?: boolean;
  lexicalLimit: number;
  memoryTypes?: Array<MemoryType>;
  query: string;
  rrfK: number;
  scope: RetrievalScope;
  updatedAfter?: string;
};

export type HybridSearchResult = {
  denseResults: ReadonlyArray<DenseSearchHit>;
  features: QueryFeatures;
  fusedResults: ReadonlyArray<FusedSearchHit>;
  lexicalResults: ReadonlyArray<LexicalSearchHit>;
  weights: RetrievalWeights;
};

/**
 * Calls a port. Ports may be synchronous or return a Promise; `Promise.try` invokes them immediately
 * in both cases. A core error (for example a ValidationError from a candidate filter) is an expected
 * failure the port reports on purpose, so it fails the pipeline as itself and transports return its
 * code; any other throw or rejection becomes a RetrievalError carrying the original error.
 */
export function callPort<A>(
  stage: RetrievalStage,
  run: () => A | PromiseLike<A>,
): Effect.Effect<A, MemoraError | RetrievalError> {
  return Effect.tryPromise({
    try: () => Promise.try(run),
    catch: (cause) => (isMemoraError(cause) ? cause : new RetrievalError({ cause, stage })),
  });
}

/** Runs one port call as a pipeline stage, in its own `Retrieval.<stage>` span. */
export function runStage<A>(
  stage: RetrievalStage,
  run: () => A | PromiseLike<A>,
): Effect.Effect<A, MemoraError | RetrievalError> {
  return callPort(stage, run).pipe(Effect.withSpan(`Retrieval.${stage}`));
}

/** Query analysis, weight choice, lexical and dense retrieval in parallel, then weighted RRF. */
export const runHybridSearch = Effect.fnUntraced(function* (
  ports: MemorySearchServiceDependencies,
  request: HybridSearchRequest,
) {
  const features = yield* runStage("query_analysis", () => ports.queryAnalyzer.analyzeQuery(request.query));
  const weights = yield* runStage("weighting", () => ports.weightChooser.chooseWeights(features));
  const [lexicalResults, denseResults] = yield* Effect.all(
    [
      runStage("lexical", () =>
        ports.lexicalRetriever.searchLexically({
          includeDeprecated: request.includeDeprecated,
          limit: request.lexicalLimit,
          memoryTypes: request.memoryTypes,
          query: request.query,
          scope: request.scope,
          updatedAfter: request.updatedAfter,
        }),
      ),
      runStage("dense", () =>
        ports.denseRetriever.searchDensely({
          includeDeprecated: request.includeDeprecated,
          limit: request.denseLimit,
          memoryTypes: request.memoryTypes,
          query: request.query,
          scope: request.scope,
          updatedAfter: request.updatedAfter,
        }),
      ),
    ],
    { concurrency: 2 },
  );
  const fusedResults = yield* runStage("fusion", () =>
    ports.fusionEngine.fuse(createRankedLists(lexicalResults, denseResults, weights), { k: request.rrfK }),
  );

  return { denseResults, features, fusedResults, lexicalResults, weights } satisfies HybridSearchResult;
});

export function requireNonEmptyString(
  value: string | undefined,
  fieldName: string,
): Effect.Effect<void, ValidationError> {
  return !value || value.trim().length === 0
    ? Effect.fail(new ValidationError({ message: `${fieldName} must be a non-empty string.` }))
    : Effect.void;
}

export function requirePositiveInteger(value: number, fieldName: string): Effect.Effect<void, ValidationError> {
  return Number.isInteger(value) && value > 0
    ? Effect.void
    : Effect.fail(new ValidationError({ message: `${fieldName} must be a positive integer.` }));
}

/**
 * Runs a pipeline for the Promise facades. Their callers map rejections to transport errors by
 * class, `code` and message, so a port failure rejects with the port's own error, as it did before
 * the pipelines ran on Effect. Core errors reject as themselves: they extend Error and carry the
 * message the plain Error used to have.
 */
export function runPipelineAsPromise<A>(effect: Effect.Effect<A, MemoraError | RetrievalError>): Promise<A> {
  return Effect.runPromise(effect.pipe(Effect.catchTag("RetrievalError", (error) => Effect.die(error.cause))));
}

function createRankedLists(
  lexicalResults: ReadonlyArray<LexicalSearchHit>,
  denseResults: ReadonlyArray<DenseSearchHit>,
  weights: RetrievalWeights,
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
