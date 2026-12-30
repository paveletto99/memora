import type { SQLiteConnection, SQLiteParameter } from "../sqlite.js";
import type {
  CreateMemoryCandidateInput,
  CreateMemoryInput,
  ListMemoriesOptions,
  PersistedMemory,
  UpdateMemoryCandidateInput,
  UpdateMemoryStatusInput,
} from "../types.js";
import { readMemoryConfidence, readMemoryStatus, readMemoryType, readMemoryVisibility } from "./vocabularyColumns.js";

type MemoryRow = {
  body: string;
  confidence: string | null;
  created_at: string;
  created_by: string;
  expires_at: string | null;
  id: string;
  project_id: string | null;
  reviewed_at: string | null;
  reviewed_by: string | null;
  review_notes: string | null;
  source_artifact_id: string | null;
  source_span: string | null;
  status: string;
  summary: string;
  supersedes_memory_id: string | null;
  team_id: string;
  title: string;
  type: string;
  updated_at: string;
  visibility: string;
};

const DEFAULT_LIST_LIMIT = 50;

const MEMORY_COLUMNS = `
  id,
  type,
  title,
  summary,
  body,
  team_id,
  project_id,
  reviewed_by,
  reviewed_at,
  review_notes,
  source_artifact_id,
  source_span,
  visibility,
  status,
  confidence,
  supersedes_memory_id,
  expires_at,
  created_by,
  created_at,
  updated_at
`;

export type MemoryRepository = {
  createMemory(input: CreateMemoryInput): PersistedMemory;
  createMemoryCandidate(input: CreateMemoryCandidateInput): PersistedMemory;
  getMemoryById(id: string): PersistedMemory | null;
  listMemories(options?: ListMemoriesOptions): Array<PersistedMemory>;
  /** The IDs that the team's memories name in supersedesMemoryId, whatever their status. */
  listSupersededMemoryIds(teamId: string): Array<string>;
  updateMemoryCandidate(input: UpdateMemoryCandidateInput): PersistedMemory | null;
  updateMemoryStatus(input: UpdateMemoryStatusInput): PersistedMemory | null;
};

export function createMemoryRepository(connection: SQLiteConnection): MemoryRepository {
  const insertMemory = connection.prepare(`
    INSERT INTO memories (
      id,
      type,
      title,
      summary,
      body,
      team_id,
      project_id,
      source_artifact_id,
      source_span,
      visibility,
      status,
      confidence,
      supersedes_memory_id,
      expires_at,
      created_by,
      created_at,
      updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    RETURNING ${MEMORY_COLUMNS};
  `);

  const selectMemoryById = connection.prepare(`
    SELECT ${MEMORY_COLUMNS}
    FROM memories
    WHERE id = ?
    LIMIT 1;
  `);

  const selectSupersededMemoryIds = connection.prepare(`
    SELECT DISTINCT supersedes_memory_id AS id
    FROM memories
    WHERE team_id = ? AND supersedes_memory_id IS NOT NULL;
  `);

  const updateMemoryStatus = connection.prepare(`
    UPDATE memories
    SET status = ?, updated_at = ?, reviewed_by = ?, reviewed_at = ?, review_notes = ?
    WHERE id = ?
    RETURNING ${MEMORY_COLUMNS};
  `);

  const updateMemoryCandidate = connection.prepare(`
    UPDATE memories
    SET type = ?, title = ?, summary = ?, body = ?, visibility = ?, confidence = ?, review_notes = ?, updated_at = ?
    WHERE id = ?
    RETURNING ${MEMORY_COLUMNS};
  `);

  return {
    createMemory(input: CreateMemoryInput): PersistedMemory {
      validateMemoryInput(input);

      const row = insertMemory.get<MemoryRow>(
        input.id,
        input.type,
        input.title,
        input.summary,
        input.body,
        input.teamId,
        input.projectId ?? null,
        input.sourceArtifactId ?? null,
        input.sourceSpan ?? null,
        input.visibility,
        input.status,
        input.confidence ?? null,
        input.supersedesMemoryId ?? null,
        input.expiresAt ?? null,
        input.createdBy,
        input.createdAt,
        input.updatedAt,
      );

      if (!row) {
        throw new Error(`Failed to insert memory ${input.id}.`);
      }

      return mapMemoryRow(row);
    },
    createMemoryCandidate(input: CreateMemoryCandidateInput): PersistedMemory {
      return this.createMemory({
        ...input,
        status: input.status ?? "draft",
      });
    },
    getMemoryById(id: string): PersistedMemory | null {
      assertNonEmptyString(id, "id");

      const row = selectMemoryById.get<MemoryRow>(id);

      return row ? mapMemoryRow(row) : null;
    },
    listMemories(options: ListMemoriesOptions = {}): Array<PersistedMemory> {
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

      if (options.type) {
        filters.push("type = ?");
        parameters.push(options.type);
      }

      if (options.status) {
        filters.push("status = ?");
        parameters.push(options.status);
      }

      if (options.visibility) {
        filters.push("visibility = ?");
        parameters.push(options.visibility);
      }

      if (options.updatedAfter) {
        assertNonEmptyString(options.updatedAfter, "updatedAfter");
        filters.push("updated_at >= ?");
        parameters.push(options.updatedAfter);
      }

      const limit = normalizeLimit(options.limit, DEFAULT_LIST_LIMIT);
      const whereClause = filters.length > 0 ? `WHERE ${filters.join(" AND ")}` : "";
      const statement = connection.prepare(`
        SELECT ${MEMORY_COLUMNS}
        FROM memories
        ${whereClause}
        ORDER BY updated_at DESC
        LIMIT ?;
      `);

      const rows = statement.all<MemoryRow>(...parameters, limit);

      return rows.map(mapMemoryRow);
    },
    listSupersededMemoryIds(teamId: string): Array<string> {
      assertNonEmptyString(teamId, "teamId");

      return selectSupersededMemoryIds.all<{ id: string }>(teamId).map((row) => row.id);
    },
    updateMemoryCandidate(input: UpdateMemoryCandidateInput): PersistedMemory | null {
      validateUpdateMemoryCandidateInput(input);

      const row = updateMemoryCandidate.get<MemoryRow>(
        input.type,
        input.title,
        input.summary,
        input.body,
        input.visibility,
        input.confidence ?? null,
        input.reviewNotes ?? null,
        input.updatedAt,
        input.id,
      );

      return row ? mapMemoryRow(row) : null;
    },
    updateMemoryStatus(input: UpdateMemoryStatusInput): PersistedMemory | null {
      assertNonEmptyString(input.id, "id");
      assertNonEmptyString(input.updatedAt, "updatedAt");

      if (input.reviewedBy) {
        assertNonEmptyString(input.reviewedBy, "reviewedBy");
      }

      if (input.reviewedAt) {
        assertNonEmptyString(input.reviewedAt, "reviewedAt");
      }

      if (input.reviewNotes) {
        assertNonEmptyString(input.reviewNotes, "reviewNotes");
      }

      const row = updateMemoryStatus.get<MemoryRow>(
        input.status,
        input.updatedAt,
        input.reviewedBy ?? null,
        input.reviewedAt ?? null,
        input.reviewNotes ?? null,
        input.id,
      );

      return row ? mapMemoryRow(row) : null;
    },
  };
}

function mapMemoryRow(row: MemoryRow): PersistedMemory {
  return {
    body: row.body,
    confidence:
      row.confidence === null ? undefined : readMemoryConfidence(row.confidence, "memories.confidence", row.id),
    createdAt: row.created_at,
    createdBy: row.created_by,
    expiresAt: row.expires_at ?? undefined,
    id: row.id,
    projectId: row.project_id ?? undefined,
    reviewedAt: row.reviewed_at ?? undefined,
    reviewedBy: row.reviewed_by ?? undefined,
    reviewNotes: row.review_notes ?? undefined,
    sourceArtifactId: row.source_artifact_id ?? undefined,
    sourceSpan: row.source_span ?? undefined,
    status: readMemoryStatus(row.status, "memories.status", row.id),
    summary: row.summary,
    supersedesMemoryId: row.supersedes_memory_id ?? undefined,
    teamId: row.team_id,
    title: row.title,
    type: readMemoryType(row.type, "memories.type", row.id),
    updatedAt: row.updated_at,
    visibility: readMemoryVisibility(row.visibility, "memories.visibility", row.id),
  };
}

function validateUpdateMemoryCandidateInput(input: UpdateMemoryCandidateInput): void {
  assertNonEmptyString(input.id, "id");
  assertNonEmptyString(input.type, "type");
  assertNonEmptyString(input.title, "title");
  assertNonEmptyString(input.summary, "summary");
  assertNonEmptyString(input.body, "body");
  assertNonEmptyString(input.visibility, "visibility");
  assertNonEmptyString(input.updatedAt, "updatedAt");

  if (input.confidence) {
    assertNonEmptyString(input.confidence, "confidence");
  }

  if (input.reviewNotes) {
    assertNonEmptyString(input.reviewNotes, "reviewNotes");
  }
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

function validateMemoryInput(input: CreateMemoryInput): void {
  assertNonEmptyString(input.id, "id");
  assertNonEmptyString(input.type, "type");
  assertNonEmptyString(input.title, "title");
  assertNonEmptyString(input.summary, "summary");
  assertNonEmptyString(input.body, "body");
  assertNonEmptyString(input.teamId, "teamId");
  assertNonEmptyString(input.visibility, "visibility");
  assertNonEmptyString(input.status, "status");
  assertNonEmptyString(input.createdBy, "createdBy");
  assertNonEmptyString(input.createdAt, "createdAt");
  assertNonEmptyString(input.updatedAt, "updatedAt");

  if (input.projectId) {
    assertNonEmptyString(input.projectId, "projectId");
  }

  if (input.sourceArtifactId) {
    assertNonEmptyString(input.sourceArtifactId, "sourceArtifactId");
  }

  if (input.sourceSpan) {
    assertNonEmptyString(input.sourceSpan, "sourceSpan");
  }

  if (input.supersedesMemoryId) {
    assertNonEmptyString(input.supersedesMemoryId, "supersedesMemoryId");
  }

  if (input.expiresAt) {
    assertNonEmptyString(input.expiresAt, "expiresAt");
  }
}

function assertNonEmptyString(value: string, fieldName: string): void {
  if (value.trim().length === 0) {
    throw new Error(`${fieldName} must be a non-empty string.`);
  }
}
