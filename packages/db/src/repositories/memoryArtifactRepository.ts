import type { SQLiteConnection, SQLiteParameter } from "../sqlite.js";
import type { CreateMemoryArtifactInput, ListMemoryArtifactsOptions, PersistedMemoryArtifact } from "../types.js";
import { readMemoryArtifactSourceType, readMemoryVisibility } from "./vocabularyColumns.js";

type MemoryArtifactRow = {
  content_hash: string | null;
  created_at: string;
  created_by: string;
  id: string;
  project_id: string | null;
  raw_text_path: string;
  source_type: string;
  suggested_visibility: string;
  team_id: string;
  title: string;
  updated_at: string;
};

const DEFAULT_LIST_LIMIT = 50;

const MEMORY_ARTIFACT_COLUMNS = `
  id,
  source_type,
  title,
  raw_text_path,
  content_hash,
  team_id,
  project_id,
  suggested_visibility,
  created_by,
  created_at,
  updated_at
`;

export type MemoryArtifactRepository = {
  createMemoryArtifact(input: CreateMemoryArtifactInput): PersistedMemoryArtifact;
  getMemoryArtifactById(id: string): PersistedMemoryArtifact | null;
  listMemoryArtifacts(options?: ListMemoryArtifactsOptions): Array<PersistedMemoryArtifact>;
};

export function createMemoryArtifactRepository(connection: SQLiteConnection): MemoryArtifactRepository {
  const insertMemoryArtifact = connection.prepare(`
    INSERT INTO memory_artifacts (
      id,
      source_type,
      title,
      raw_text_path,
      content_hash,
      team_id,
      project_id,
      suggested_visibility,
      created_by,
      created_at,
      updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    RETURNING ${MEMORY_ARTIFACT_COLUMNS};
  `);

  const selectMemoryArtifactById = connection.prepare(`
    SELECT ${MEMORY_ARTIFACT_COLUMNS}
    FROM memory_artifacts
    WHERE id = ?
    LIMIT 1;
  `);

  return {
    createMemoryArtifact(input: CreateMemoryArtifactInput): PersistedMemoryArtifact {
      validateMemoryArtifactInput(input);

      const row = insertMemoryArtifact.get<MemoryArtifactRow>(
        input.id,
        input.sourceType,
        input.title,
        input.rawTextPath,
        input.contentHash ?? null,
        input.teamId,
        input.projectId ?? null,
        input.suggestedVisibility,
        input.createdBy,
        input.createdAt,
        input.updatedAt,
      );

      if (!row) {
        throw new Error(`Failed to insert memory artifact ${input.id}.`);
      }

      return mapMemoryArtifactRow(row);
    },
    getMemoryArtifactById(id: string): PersistedMemoryArtifact | null {
      assertNonEmptyString(id, "id");

      const row = selectMemoryArtifactById.get<MemoryArtifactRow>(id);

      return row ? mapMemoryArtifactRow(row) : null;
    },
    listMemoryArtifacts(options: ListMemoryArtifactsOptions = {}): Array<PersistedMemoryArtifact> {
      const filters: Array<string> = [];
      const parameters: Array<SQLiteParameter> = [];

      if (options.teamId) {
        assertNonEmptyString(options.teamId, "teamId");
        filters.push("team_id = ?");
        parameters.push(options.teamId);
      }

      if (options.projectId) {
        assertNonEmptyString(options.projectId, "projectId");
        filters.push("project_id = ?");
        parameters.push(options.projectId);
      }

      if (options.sourceType) {
        filters.push("source_type = ?");
        parameters.push(options.sourceType);
      }

      if (options.suggestedVisibility) {
        filters.push("suggested_visibility = ?");
        parameters.push(options.suggestedVisibility);
      }

      if (options.createdBy) {
        assertNonEmptyString(options.createdBy, "createdBy");
        filters.push("created_by = ?");
        parameters.push(options.createdBy);
      }

      if (options.createdAfter) {
        assertNonEmptyString(options.createdAfter, "createdAfter");
        filters.push("created_at >= ?");
        parameters.push(options.createdAfter);
      }

      const limit = normalizeLimit(options.limit, DEFAULT_LIST_LIMIT);
      const whereClause = filters.length > 0 ? `WHERE ${filters.join(" AND ")}` : "";
      const statement = connection.prepare(`
        SELECT ${MEMORY_ARTIFACT_COLUMNS}
        FROM memory_artifacts
        ${whereClause}
        ORDER BY created_at DESC
        LIMIT ?;
      `);

      const rows = statement.all<MemoryArtifactRow>(...parameters, limit);

      return rows.map(mapMemoryArtifactRow);
    },
  };
}

function mapMemoryArtifactRow(row: MemoryArtifactRow): PersistedMemoryArtifact {
  return {
    contentHash: row.content_hash ?? undefined,
    createdAt: row.created_at,
    createdBy: row.created_by,
    id: row.id,
    projectId: row.project_id ?? undefined,
    rawTextPath: row.raw_text_path,
    sourceType: readMemoryArtifactSourceType(row.source_type, "memory_artifacts.source_type", row.id),
    suggestedVisibility: readMemoryVisibility(
      row.suggested_visibility,
      "memory_artifacts.suggested_visibility",
      row.id,
    ),
    teamId: row.team_id,
    title: row.title,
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

function validateMemoryArtifactInput(input: CreateMemoryArtifactInput): void {
  assertNonEmptyString(input.id, "id");
  assertNonEmptyString(input.sourceType, "sourceType");
  assertNonEmptyString(input.title, "title");
  assertNonEmptyString(input.rawTextPath, "rawTextPath");
  assertNonEmptyString(input.teamId, "teamId");
  assertNonEmptyString(input.suggestedVisibility, "suggestedVisibility");
  assertNonEmptyString(input.createdBy, "createdBy");
  assertNonEmptyString(input.createdAt, "createdAt");
  assertNonEmptyString(input.updatedAt, "updatedAt");

  if (input.contentHash) {
    assertNonEmptyString(input.contentHash, "contentHash");
  }

  if (input.projectId) {
    assertNonEmptyString(input.projectId, "projectId");
  }
}

function assertNonEmptyString(value: string, fieldName: string): void {
  if (value.trim().length === 0) {
    throw new Error(`${fieldName} must be a non-empty string.`);
  }
}
