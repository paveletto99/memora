import type { SQLiteConnection, SQLiteParameter } from "../sqlite.js";
import type {
  CreateMemoryChunkVectorInput,
  MemoryChunkVectorEmbedding,
  PersistedMemoryChunkVector,
  SearchMemoryChunksVectorOptions,
  VectorMemoryChunkResult,
} from "../types.js";
import { readMemoryStatus, readMemoryType } from "./vocabularyColumns.js";

type MemoryChunkVectorRow = {
  chunk_id: string;
  embedding_dimension: number;
  embedding_model: string;
  project_id: string | null;
  team_id: string;
  vector_created_at: string;
};

type SearchMemoryChunkVectorRow = {
  chunk_index: number;
  chunk_text: string;
  created_at: string;
  embedding_dimension: number;
  embedding_model: string;
  id: string;
  memory_id: string;
  memory_status: string;
  memory_type: string;
  project_id: string | null;
  team_id: string;
  token_count: number | null;
  updated_at: string;
  vector_created_at: string;
  vector_distance: number | null;
};

export const MEMORY_CHUNK_VECTOR_DIMENSION = 1536;

const DEFAULT_VECTOR_LIMIT = 25;
const EMPTY_PROJECT_ID = "";

const MEMORY_CHUNK_VECTOR_COLUMNS = `
  chunk_id,
  team_id,
  project_id,
  embedding_model,
  embedding_dimension,
  vector_created_at
`;

const QUALIFIED_MEMORY_CHUNK_COLUMNS = `
  memory_chunks.id AS id,
  memory_chunks.memory_id AS memory_id,
  memory_chunks.team_id AS team_id,
  memory_chunks.project_id AS project_id,
  memory_chunks.chunk_text AS chunk_text,
  memory_chunks.chunk_index AS chunk_index,
  memory_chunks.memory_type AS memory_type,
  memory_chunks.memory_status AS memory_status,
  memory_chunks.token_count AS token_count,
  memory_chunks.created_at AS created_at,
  memory_chunks.updated_at AS updated_at
`;

export type MemoryChunkVectorRepository = {
  deleteMemoryChunkVectorsByChunkIds(chunkIds: ReadonlyArray<string>): void;
  searchMemoryChunksVector(
    queryEmbedding: MemoryChunkVectorEmbedding,
    options: SearchMemoryChunksVectorOptions,
  ): Array<VectorMemoryChunkResult>;
  upsertMemoryChunkVectors(input: ReadonlyArray<CreateMemoryChunkVectorInput>): Array<PersistedMemoryChunkVector>;
};

export function createMemoryChunkVectorRepository(connection: SQLiteConnection): MemoryChunkVectorRepository {
  const upsertMemoryChunkVector = connection.prepare(`
    INSERT OR REPLACE INTO memory_chunk_vectors (
      chunk_id,
      team_id,
      project_id,
      embedding_model,
      embedding_dimension,
      vector_created_at,
      embedding
    )
    VALUES (?, ?, ?, ?, CAST(? AS INTEGER), ?, vec_f32(?));
  `);

  const selectMemoryChunkVectorByChunkId = connection.prepare(`
    SELECT ${MEMORY_CHUNK_VECTOR_COLUMNS}
    FROM memory_chunk_vectors
    WHERE chunk_id = ?;
  `);

  const deleteMemoryChunkVectorByChunkId = connection.prepare(`
    DELETE FROM memory_chunk_vectors
    WHERE chunk_id = ?;
  `);

  return {
    deleteMemoryChunkVectorsByChunkIds(chunkIds: ReadonlyArray<string>): void {
      if (chunkIds.length === 0) {
        return;
      }

      connection.transaction(() => {
        for (const chunkId of chunkIds) {
          assertNonEmptyString(chunkId, "chunkId");
          deleteMemoryChunkVectorByChunkId.run(chunkId);
        }
      });
    },
    searchMemoryChunksVector(
      queryEmbedding: MemoryChunkVectorEmbedding,
      options: SearchMemoryChunksVectorOptions,
    ): Array<VectorMemoryChunkResult> {
      assertNonEmptyString(options.teamId, "teamId");
      assertNonEmptyString(options.embeddingModel, "embeddingModel");

      if (options.projectId) {
        assertNonEmptyString(options.projectId, "projectId");
      }

      const serializedEmbedding = serializeEmbedding(queryEmbedding);
      const embeddingDimension = getEmbeddingLength(queryEmbedding);
      const limit = normalizeLimit(options.limit, DEFAULT_VECTOR_LIMIT);
      const filters = [
        "embedding MATCH vec_f32(?)",
        "k = ?",
        "memory_chunk_vectors.team_id = ?",
        "memory_chunk_vectors.embedding_model = ?",
        "memory_chunk_vectors.embedding_dimension = CAST(? AS INTEGER)",
      ];
      const parameters: Array<SQLiteParameter> = [
        serializedEmbedding,
        limit,
        options.teamId,
        options.embeddingModel,
        embeddingDimension,
      ];

      const memoryStatuses = normalizeNonEmptyValues(
        options.memoryStatuses ?? [options.memoryStatus ?? "approved"],
        "memoryStatuses",
      );
      filters.push(`memory_chunks.memory_status IN (${createPlaceholders(memoryStatuses.length)})`);
      parameters.push(...memoryStatuses);

      const projectIds = normalizeProjectIds(options);
      if (projectIds.length > 0) {
        filters.push(
          `(memory_chunks.project_id IN (${createPlaceholders(projectIds.length)}) OR memory_chunks.project_id IS NULL)`,
        );
        parameters.push(...projectIds);
      }

      if (options.memoryTypes && options.memoryTypes.length > 0) {
        const memoryTypes = normalizeNonEmptyValues(options.memoryTypes, "memoryTypes");
        filters.push(`memory_chunks.memory_type IN (${createPlaceholders(memoryTypes.length)})`);
        parameters.push(...memoryTypes);
      }

      if (options.updatedAfter) {
        assertNonEmptyString(options.updatedAfter, "updatedAfter");
        filters.push("memory_chunks.updated_at >= ?");
        parameters.push(options.updatedAfter);
      }

      const statement = connection.prepare(`
        SELECT
          ${QUALIFIED_MEMORY_CHUNK_COLUMNS},
          memory_chunk_vectors.embedding_model AS embedding_model,
          memory_chunk_vectors.embedding_dimension AS embedding_dimension,
          memory_chunk_vectors.vector_created_at AS vector_created_at,
          distance AS vector_distance
        FROM memory_chunk_vectors
        JOIN memory_chunks
          ON memory_chunk_vectors.chunk_id = memory_chunks.id
        WHERE ${filters.join(" AND ")}
        ORDER BY distance ASC
        LIMIT ?;
      `);
      const rows = statement.all<SearchMemoryChunkVectorRow>(...parameters, limit);

      return rows.map(mapSearchMemoryChunkVectorRow);
    },
    upsertMemoryChunkVectors(input: ReadonlyArray<CreateMemoryChunkVectorInput>): Array<PersistedMemoryChunkVector> {
      if (input.length === 0) {
        return [];
      }

      return connection.transaction(() => {
        return input.map((vector) => {
          validateCreateMemoryChunkVectorInput(vector);

          upsertMemoryChunkVector.run(
            vector.chunkId,
            vector.teamId,
            vector.projectId ?? EMPTY_PROJECT_ID,
            vector.embeddingModel,
            vector.embeddingDimension,
            vector.vectorCreatedAt,
            serializeEmbedding(vector.embedding),
          );

          const row = selectMemoryChunkVectorByChunkId.get<MemoryChunkVectorRow>(vector.chunkId);

          if (!row) {
            throw new Error(`Failed to upsert memory chunk vector ${vector.chunkId}.`);
          }

          return mapMemoryChunkVectorRow(row);
        });
      });
    },
  };
}

function mapMemoryChunkVectorRow(row: MemoryChunkVectorRow): PersistedMemoryChunkVector {
  return {
    chunkId: row.chunk_id,
    vectorCreatedAt: row.vector_created_at,
    embeddingDimension: row.embedding_dimension,
    embeddingModel: row.embedding_model,
    projectId: normalizeProjectId(row.project_id),
    teamId: row.team_id,
  };
}

function normalizeProjectId(projectId: string | null): string | undefined {
  if (projectId === null || projectId.length === 0) {
    return undefined;
  }

  return projectId;
}

function mapSearchMemoryChunkVectorRow(row: SearchMemoryChunkVectorRow): VectorMemoryChunkResult {
  return {
    chunkId: row.id,
    chunkIndex: row.chunk_index,
    chunkText: row.chunk_text,
    createdAt: row.created_at,
    distance: row.vector_distance ?? 0,
    embeddingDimension: row.embedding_dimension,
    embeddingModel: row.embedding_model,
    id: row.id,
    memoryId: row.memory_id,
    memoryStatus: readMemoryStatus(row.memory_status, "memory_chunks.memory_status", row.id),
    memoryType: readMemoryType(row.memory_type, "memory_chunks.memory_type", row.id),
    projectId: row.project_id ?? undefined,
    teamId: row.team_id,
    tokenCount: row.token_count ?? undefined,
    updatedAt: row.updated_at,
    vectorCreatedAt: row.vector_created_at,
  };
}

function normalizeEmbedding(embedding: MemoryChunkVectorEmbedding): Float32Array {
  if (ArrayBuffer.isView(embedding)) {
    return embedding;
  }

  return Float32Array.from(embedding);
}

function serializeEmbedding(embedding: MemoryChunkVectorEmbedding): Uint8Array {
  const normalizedEmbedding = normalizeEmbedding(embedding);

  return new Uint8Array(
    normalizedEmbedding.buffer,
    normalizedEmbedding.byteOffset,
    normalizedEmbedding.byteLength,
  ).slice();
}

function getEmbeddingLength(embedding: MemoryChunkVectorEmbedding): number {
  return normalizeEmbedding(embedding).length;
}

function normalizeLimit(limit: number | undefined, fallback: number): number {
  if (limit === undefined) {
    return fallback;
  }

  if (!Number.isInteger(limit) || limit <= 0) {
    throw new Error("limit must be a positive integer.");
  }

  return limit;
}

function normalizeNonEmptyValues<T extends string>(values: ReadonlyArray<T>, fieldName: string): Array<T> {
  if (values.length === 0) {
    throw new Error(`${fieldName} must contain at least one value when provided.`);
  }

  const normalizedValues = [...new Set(values)];

  normalizedValues.forEach((value) => {
    assertNonEmptyString(value, fieldName);
  });

  return normalizedValues;
}

function normalizeProjectIds(options: SearchMemoryChunksVectorOptions): Array<string> {
  const projectIds = [...(options.projectIds ?? []), ...(options.projectId ? [options.projectId] : [])];

  if (projectIds.length === 0) {
    return [];
  }

  return normalizeNonEmptyValues(projectIds, "projectIds");
}

function createPlaceholders(count: number): string {
  return Array.from({ length: count }, () => "?").join(", ");
}

function validateCreateMemoryChunkVectorInput(input: CreateMemoryChunkVectorInput): void {
  assertNonEmptyString(input.chunkId, "chunkId");
  assertNonEmptyString(input.teamId, "teamId");
  assertNonEmptyString(input.embeddingModel, "embeddingModel");
  assertNonEmptyString(input.vectorCreatedAt, "vectorCreatedAt");

  if (input.projectId) {
    assertNonEmptyString(input.projectId, "projectId");
  }

  if (!Number.isInteger(input.embeddingDimension) || input.embeddingDimension <= 0) {
    throw new Error("embeddingDimension must be a positive integer.");
  }

  const embeddingLength = getEmbeddingLength(input.embedding);

  if (embeddingLength !== input.embeddingDimension) {
    throw new Error(
      `embeddingDimension ${input.embeddingDimension} does not match embedding length ${embeddingLength}.`,
    );
  }

  if (embeddingLength !== MEMORY_CHUNK_VECTOR_DIMENSION) {
    throw new Error(
      `memory_chunk_vectors currently expects ${MEMORY_CHUNK_VECTOR_DIMENSION}-dimension embeddings. Received ${embeddingLength}.`,
    );
  }
}

function assertNonEmptyString(value: string, fieldName: string): void {
  if (value.trim().length === 0) {
    throw new Error(`${fieldName} must be a non-empty string.`);
  }
}
