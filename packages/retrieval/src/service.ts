import type { ValidationError } from "@memora/core/domain";
import { Context, Effect, Layer } from "effect";
import { DEFAULT_DENSE_LIMIT, DEFAULT_HYDRATION_LIMIT, DEFAULT_LEXICAL_LIMIT, DEFAULT_RRF_K } from "./const.js";
import { createRetrievalDiagnostics } from "./diagnostics.js";
import type { RetrievalError } from "./errors.js";
import { requireNonEmptyString, runHybridSearch, runPipelineAsPromise, runStage } from "./pipeline.js";
import type {
  MemoryRetrievalService,
  MemoryRetrievalServiceDependencies,
  MemoryRetrievalServiceOptions,
  RetrievalCandidateFilterResult,
  RetrievalRequest,
  RetrievalResult,
  RetrievalScope,
} from "./types.js";

export type MemoryRetrievalShape = {
  readonly retrieveMemory: (
    input: RetrievalRequest,
  ) => Effect.Effect<RetrievalResult, ValidationError | RetrievalError>;
};

/** Builds the ContextPacket for an agent query and records its retrieval trace (MCP `retrieve_memory`). */
export class MemoryRetrieval extends Context.Service<MemoryRetrieval, MemoryRetrievalShape>()(
  "@memora/retrieval/MemoryRetrieval",
) {}

export function memoryRetrievalLayer(
  dependencies: MemoryRetrievalServiceDependencies,
  options: MemoryRetrievalServiceOptions = {},
): Layer.Layer<MemoryRetrieval> {
  return Layer.sync(MemoryRetrieval, () => makeMemoryRetrieval(dependencies, options));
}

/** Promise facade over MemoryRetrieval for callers that do not run Effect yet. */
export function createMemoryRetrievalService(
  dependencies: MemoryRetrievalServiceDependencies,
  options: MemoryRetrievalServiceOptions = {},
): MemoryRetrievalService {
  const retrieval = makeMemoryRetrieval(dependencies, options);

  return {
    retrieveMemory: (input) => runPipelineAsPromise(retrieval.retrieveMemory(input)),
  };
}

function makeMemoryRetrieval(
  dependencies: MemoryRetrievalServiceDependencies,
  options: MemoryRetrievalServiceOptions,
): MemoryRetrievalShape {
  const retrieveMemory = Effect.fn("MemoryRetrieval.retrieveMemory")(function* (input: RetrievalRequest) {
    yield* requireNonEmptyString(input.query, "query");

    const scope = yield* normalizeRetrievalScope(input);
    const { candidateFilter, traceRecorder } = dependencies;
    const includeDeprecated = input.freshness?.includeDeprecated;
    const updatedAfter = input.freshness?.updatedAfter;

    const { denseResults, features, fusedResults, lexicalResults, weights } = yield* runHybridSearch(dependencies, {
      denseLimit: options.denseLimit ?? DEFAULT_DENSE_LIMIT,
      includeDeprecated,
      lexicalLimit: options.lexicalLimit ?? DEFAULT_LEXICAL_LIMIT,
      memoryTypes: input.memoryTypes,
      query: input.query,
      rrfK: options.rrfK ?? DEFAULT_RRF_K,
      scope,
      updatedAfter,
    });
    const candidates = yield* runStage("hydration", () =>
      dependencies.hydrator.hydrateCandidates(fusedResults, {
        limit: options.hydrationLimit ?? DEFAULT_HYDRATION_LIMIT,
      }),
    );
    const filtered: RetrievalCandidateFilterResult = candidateFilter
      ? yield* runStage("filtering", () =>
          candidateFilter.filterCandidates(candidates, {
            includeDeprecated,
            memoryTypes: input.memoryTypes,
            query: input.query,
            scope,
            updatedAfter,
          }),
        )
      : { candidates };
    const reranked = yield* runStage("reranking", () =>
      dependencies.reranker.rerank(input.query, filtered.candidates, features),
    );
    const deduped = yield* runStage("dedupe", () =>
      dependencies.deduper.dedupeByMemory(reranked, {
        maxTotalChunks: input.maxItems,
      }),
    );
    const conflicts = yield* runStage("conflicts", () => dependencies.conflictDetector.detectConflicts(deduped));
    const diagnostics = createRetrievalDiagnostics({
      denseResults,
      fusedResults,
      lexicalResults,
      omitted: {
        ...filtered.omitted,
        duplicate: (filtered.omitted?.duplicate ?? 0) + reranked.length - deduped.length,
      },
    });

    const result = yield* runStage("context_building", () =>
      dependencies.contextBuilder({
        candidates: deduped,
        conflicts,
        diagnostics,
        features,
        includeDeprecated,
        query: input.query,
        scope,
      }),
    );

    if (traceRecorder) {
      yield* runStage("trace_recording", () =>
        traceRecorder.recordRetrievalTrace({
          diagnostics,
          features,
          query: input.query,
          result,
          scope,
          weights,
        }),
      );
    }

    return result;
  });

  return MemoryRetrieval.of({ retrieveMemory });
}

const normalizeRetrievalScope = Effect.fnUntraced(function* (input: RetrievalRequest) {
  const scope: RetrievalScope = {
    projectIds: input.scope?.projectIds ?? input.projectIds,
    teamId: input.scope?.teamId ?? input.teamId,
    userId: input.scope?.userId ?? input.userId,
  };

  yield* requireNonEmptyString(scope.teamId, "teamId");

  for (const projectId of scope.projectIds ?? []) {
    yield* requireNonEmptyString(projectId, "projectIds");
  }

  if (scope.userId) {
    yield* requireNonEmptyString(scope.userId, "userId");
  }

  return scope;
});
