import {
  createDenseRetriever,
  createLexicalRetriever,
  createQueryAnalyzer,
  createRankFusionEngine,
  createRetrievalWeightChooser,
  MemorySearch,
  memorySearchLayer,
} from "@memora/retrieval";
import type {
  DenseEmbeddingProvider,
  DenseMemoryChunkVectorSearchRepository,
  LexicalMemoryChunkSearchRepository,
  MemorySearchService,
  SearchMemoriesRequest,
} from "@memora/retrieval";
import { Effect, Layer } from "effect";
import { GraphqlRepositories } from "./repositories.js";
import type { GraphqlRepositoriesShape } from "./repositories.js";

/**
 * Hybrid memory search over the GraphQL repositories: lexical retrieval over memory chunks and dense
 * retrieval over chunk vectors, fused with weighted RRF.
 */
export function apiMemorySearchLayer(
  embeddingProvider: DenseEmbeddingProvider,
): Layer.Layer<MemorySearch, never, GraphqlRepositories> {
  return Layer.unwrap(
    Effect.gen(function* () {
      const repositories = yield* GraphqlRepositories;

      return memorySearchLayer({
        denseRetriever: createDenseRetriever(vectorSearchRepository(repositories), embeddingProvider),
        fusionEngine: createRankFusionEngine(),
        lexicalRetriever: createLexicalRetriever(lexicalSearchRepository(repositories)),
        queryAnalyzer: createQueryAnalyzer(),
        weightChooser: createRetrievalWeightChooser(),
      });
    }),
  );
}

/** Serves a Promise-based search service injected through `createMemoraGraphqlServer` as MemorySearch. */
export function injectedMemorySearchLayer(service: MemorySearchService): Layer.Layer<MemorySearch> {
  return Layer.succeed(
    MemorySearch,
    MemorySearch.of({
      // A rejection is a defect, which the transport reports by the rejected error's own message.
      searchMemories: Effect.fn("MemorySearch.searchMemories")(function* (input: SearchMemoriesRequest) {
        return yield* Effect.promise(() => service.searchMemories(input));
      }),
    }),
  );
}

// The retrievers call their repositories synchronously, so these adapters run the Effect repositories
// to completion. A failure throws its PersistenceError, which the pipeline wraps in a RetrievalError.
function lexicalSearchRepository(repositories: GraphqlRepositoriesShape): LexicalMemoryChunkSearchRepository {
  return {
    searchMemoryChunksLexical: (query, options) =>
      Effect.runSync(repositories.memoryChunks.searchMemoryChunksLexical(query, options)),
  };
}

function vectorSearchRepository(repositories: GraphqlRepositoriesShape): DenseMemoryChunkVectorSearchRepository {
  const vectors = repositories.memoryChunkVectors;

  return {
    searchMemoryChunksVector: (queryEmbedding, options) =>
      vectors ? Effect.runSync(vectors.searchMemoryChunksVector(queryEmbedding, options)) : [],
  };
}
