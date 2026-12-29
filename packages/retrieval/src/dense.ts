import { InternalError, ValidationError } from "@memora/core/domain";
import { DEFAULT_DENSE_EMBEDDING_MODEL, DEFAULT_DENSE_LIMIT } from "./const.js";
import type {
  DenseEmbedding,
  DenseEmbeddingProvider,
  DenseMemoryChunkVectorSearchRepository,
  DenseMemoryChunkVectorSearchResult,
  DenseRetriever,
  DenseRetrieverOptions,
  DenseSearchHit,
  DenseSearchRequest,
  MemoryStatus,
} from "./types.js";

export function createDenseRetriever(
  repository: DenseMemoryChunkVectorSearchRepository,
  embeddingProvider: DenseEmbeddingProvider,
  options: DenseRetrieverOptions = {},
): DenseRetriever {
  return {
    async searchDensely(input: DenseSearchRequest): Promise<ReadonlyArray<DenseSearchHit>> {
      validateDenseSearchRequest(input);

      const embeddingModel = input.embeddingModel ?? options.defaultEmbeddingModel ?? DEFAULT_DENSE_EMBEDDING_MODEL;
      const queryEmbedding = await embeddingProvider.embedQuery({
        embeddingModel,
        query: input.query,
      });
      validateDenseEmbedding(queryEmbedding);

      const memoryStatuses: Array<MemoryStatus> = input.includeDeprecated ? ["approved", "deprecated"] : ["approved"];
      const results = repository.searchMemoryChunksVector(queryEmbedding, {
        embeddingModel,
        limit: input.limit ?? DEFAULT_DENSE_LIMIT,
        memoryStatuses,
        memoryTypes: input.memoryTypes,
        projectIds: input.scope.projectIds,
        teamId: input.scope.teamId,
        updatedAfter: input.updatedAfter,
      });

      return [...results].sort(compareDenseResults).map((result, index) => {
        const chunkId = result.chunkId ?? result.id;
        if (!chunkId) {
          throw new InternalError({ message: "Dense search result must include chunkId or id." });
        }

        return {
          chunkId,
          distance: result.distance,
          memoryId: result.memoryId,
          rank: index + 1,
          score: normalizeDenseScore(result),
        };
      });
    },
  };
}

function validateDenseSearchRequest(input: DenseSearchRequest): void {
  assertNonEmptyString(input.query, "query");
  assertNonEmptyString(input.scope.teamId, "scope.teamId");

  normalizeLimit(input.limit ?? DEFAULT_DENSE_LIMIT);

  input.scope.projectIds?.forEach((projectId) => {
    assertNonEmptyString(projectId, "scope.projectIds");
  });

  input.memoryTypes?.forEach((memoryType) => {
    assertNonEmptyString(memoryType, "memoryTypes");
  });

  if (input.updatedAfter) {
    assertNonEmptyString(input.updatedAfter, "updatedAfter");
  }

  if (input.embeddingModel) {
    assertNonEmptyString(input.embeddingModel, "embeddingModel");
  }
}

function validateDenseEmbedding(embedding: DenseEmbedding): void {
  const embeddingLength = embedding.length;

  if (!Number.isInteger(embeddingLength) || embeddingLength <= 0) {
    throw new InternalError({ message: "query embedding must contain at least one dimension." });
  }
}

function compareDenseResults(
  left: DenseMemoryChunkVectorSearchResult,
  right: DenseMemoryChunkVectorSearchResult,
): number {
  if (left.distance !== undefined && right.distance !== undefined) {
    return left.distance - right.distance;
  }

  if (left.distance !== undefined) {
    return -1;
  }

  if (right.distance !== undefined) {
    return 1;
  }

  return (right.score ?? 0) - (left.score ?? 0);
}

function normalizeDenseScore(result: DenseMemoryChunkVectorSearchResult): number {
  if (result.score !== undefined) {
    return result.score;
  }

  if (result.distance === undefined) {
    return 0;
  }

  return Number((1 / (1 + Math.max(0, result.distance))).toFixed(6));
}

function normalizeLimit(limit: number): number {
  if (!Number.isInteger(limit) || limit <= 0) {
    throw new ValidationError({ message: "limit must be a positive integer." });
  }

  return limit;
}

function assertNonEmptyString(value: string, fieldName: string): void {
  if (value.trim().length === 0) {
    throw new ValidationError({ message: `${fieldName} must be a non-empty string.` });
  }
}
