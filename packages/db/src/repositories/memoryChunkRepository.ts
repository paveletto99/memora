import type { SQLiteConnection, SQLiteParameter } from "../sqlite.js";
import type {
  CreateMemoryChunkInput,
  LexicalMemoryChunkResult,
  ListMemoryChunksOptions,
  PersistedMemoryChunk,
  SearchMemoryChunksLexicalOptions,
} from "../types.js";
import { readMemoryStatus, readMemoryType } from "./vocabularyColumns.js";

type MemoryChunkRow = {
  chunk_index: number;
  chunk_text: string;
  created_at: string;
  id: string;
  lexical_score?: number;
  memory_id: string;
  memory_status: string;
  memory_type: string;
  project_id: string | null;
  team_id: string;
  token_count: number | null;
  updated_at: string;
};

const DEFAULT_LEXICAL_LIMIT = 25;

const MEMORY_CHUNK_COLUMNS = `
  id,
  memory_id,
  team_id,
  project_id,
  chunk_text,
  chunk_index,
  memory_type,
  memory_status,
  token_count,
  created_at,
  updated_at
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

export type MemoryChunkRepository = {
  createMemoryChunks(input: ReadonlyArray<CreateMemoryChunkInput>): Array<PersistedMemoryChunk>;
  listMemoryChunksByMemoryId(options: ListMemoryChunksOptions): Array<PersistedMemoryChunk>;
  searchMemoryChunksLexical(query: string, options: SearchMemoryChunksLexicalOptions): Array<LexicalMemoryChunkResult>;
};

export function createMemoryChunkRepository(connection: SQLiteConnection): MemoryChunkRepository {
  const insertMemoryChunk = connection.prepare(`
    INSERT INTO memory_chunks (
      id,
      memory_id,
      team_id,
      project_id,
      chunk_text,
      chunk_index,
      memory_type,
      memory_status,
      token_count,
      created_at,
      updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    RETURNING ${MEMORY_CHUNK_COLUMNS};
  `);

  const selectChunksByMemoryId = connection.prepare(`
    SELECT ${MEMORY_CHUNK_COLUMNS}
    FROM memory_chunks
    WHERE memory_id = ?
    ORDER BY chunk_index ASC;
  `);

  return {
    createMemoryChunks(input: ReadonlyArray<CreateMemoryChunkInput>): Array<PersistedMemoryChunk> {
      if (input.length === 0) {
        return [];
      }

      return connection.transaction(() => {
        return input.map((chunk) => {
          validateMemoryChunkInput(chunk);

          const row = insertMemoryChunk.get<MemoryChunkRow>(
            chunk.id,
            chunk.memoryId,
            chunk.teamId,
            chunk.projectId ?? null,
            chunk.chunkText,
            chunk.chunkIndex,
            chunk.memoryType,
            chunk.memoryStatus,
            chunk.tokenCount ?? null,
            chunk.createdAt,
            chunk.updatedAt,
          );

          if (!row) {
            throw new Error(`Failed to insert memory chunk ${chunk.id}.`);
          }

          return mapMemoryChunkRow(row);
        });
      });
    },
    listMemoryChunksByMemoryId(options: ListMemoryChunksOptions): Array<PersistedMemoryChunk> {
      assertNonEmptyString(options.memoryId, "memoryId");

      const rows = selectChunksByMemoryId.all<MemoryChunkRow>(options.memoryId);

      return rows.map(mapMemoryChunkRow);
    },
    searchMemoryChunksLexical(
      query: string,
      options: SearchMemoryChunksLexicalOptions,
    ): Array<LexicalMemoryChunkResult> {
      assertNonEmptyString(query, "query");
      assertNonEmptyString(options.teamId, "teamId");

      if (options.projectId) {
        assertNonEmptyString(options.projectId, "projectId");
      }

      const filters = ["memory_chunks_fts MATCH ?", "memory_chunks.team_id = ?"];
      const parameters: Array<SQLiteParameter> = [query, options.teamId];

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

      const limit = normalizeLimit(options.limit, DEFAULT_LEXICAL_LIMIT);
      const statement = connection.prepare(`
        SELECT
          ${QUALIFIED_MEMORY_CHUNK_COLUMNS},
          bm25(memory_chunks_fts) AS lexical_score
        FROM memory_chunks_fts
        JOIN memory_chunks
          ON memory_chunks_fts.rowid = memory_chunks.rowid
        WHERE ${filters.join(" AND ")}
        ORDER BY lexical_score ASC
        LIMIT ?;
      `);
      const rows = statement.all<MemoryChunkRow>(...parameters, limit);

      return rows.map((row) => ({
        ...mapMemoryChunkRow(row),
        lexicalScore: row.lexical_score ?? 0,
      }));
    },
  };
}

function mapMemoryChunkRow(row: MemoryChunkRow): PersistedMemoryChunk {
  return {
    chunkIndex: row.chunk_index,
    chunkText: row.chunk_text,
    createdAt: row.created_at,
    id: row.id,
    memoryId: row.memory_id,
    memoryStatus: readMemoryStatus(row.memory_status, "memory_chunks.memory_status", row.id),
    memoryType: readMemoryType(row.memory_type, "memory_chunks.memory_type", row.id),
    projectId: row.project_id ?? undefined,
    teamId: row.team_id,
    tokenCount: row.token_count ?? undefined,
    updatedAt: row.updated_at,
  };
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

function normalizeProjectIds(options: SearchMemoryChunksLexicalOptions): Array<string> {
  const projectIds = [...(options.projectIds ?? []), ...(options.projectId ? [options.projectId] : [])];

  if (projectIds.length === 0) {
    return [];
  }

  return normalizeNonEmptyValues(projectIds, "projectIds");
}

function createPlaceholders(count: number): string {
  return Array.from({ length: count }, () => "?").join(", ");
}

function validateMemoryChunkInput(input: CreateMemoryChunkInput): void {
  assertNonEmptyString(input.id, "id");
  assertNonEmptyString(input.memoryId, "memoryId");
  assertNonEmptyString(input.teamId, "teamId");
  assertNonEmptyString(input.chunkText, "chunkText");
  assertNonEmptyString(input.memoryType, "memoryType");
  assertNonEmptyString(input.memoryStatus, "memoryStatus");
  assertNonEmptyString(input.createdAt, "createdAt");
  assertNonEmptyString(input.updatedAt, "updatedAt");

  if (input.projectId) {
    assertNonEmptyString(input.projectId, "projectId");
  }

  if (!Number.isInteger(input.chunkIndex) || input.chunkIndex < 0) {
    throw new Error("chunkIndex must be a non-negative integer.");
  }

  if (input.tokenCount !== undefined && (!Number.isInteger(input.tokenCount) || input.tokenCount < 0)) {
    throw new Error("tokenCount must be a non-negative integer when provided.");
  }
}

function assertNonEmptyString(value: string, fieldName: string): void {
  if (value.trim().length === 0) {
    throw new Error(`${fieldName} must be a non-empty string.`);
  }
}
