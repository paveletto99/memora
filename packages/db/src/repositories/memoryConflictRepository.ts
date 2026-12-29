import type { SQLiteConnection, SQLiteParameter } from "../sqlite.js";
import type {
  CreateMemoryConflictInput,
  ListMemoryConflictsOptions,
  PersistedMemoryConflict,
  UpdateMemoryConflictStatusInput,
} from "../types.js";
import { assertNonEmptyString, normalizeLimit } from "./json.js";
import { readMemoryConflictSeverity, readMemoryConflictStatus, readMemoryConflictType } from "./vocabularyColumns.js";

type MemoryConflictRow = {
  conflict_type: string;
  detected_at: string;
  explanation: string;
  id: string;
  memory_a_id: string;
  memory_b_id: string;
  project_id: string | null;
  resolved_at: string | null;
  resolved_by: string | null;
  resolution_notes: string | null;
  severity: string;
  status: string;
  team_id: string;
};

const DEFAULT_LIST_LIMIT = 50;
const MEMORY_CONFLICT_COLUMNS = `
  id,
  memory_a_id,
  memory_b_id,
  conflict_type,
  severity,
  explanation,
  status,
  team_id,
  project_id,
  detected_at,
  resolved_by,
  resolved_at,
  resolution_notes
`;

export type MemoryConflictRepository = {
  createMemoryConflict(input: CreateMemoryConflictInput): PersistedMemoryConflict;
  getMemoryConflictById(id: string): PersistedMemoryConflict | null;
  listMemoryConflicts(options?: ListMemoryConflictsOptions): Array<PersistedMemoryConflict>;
  updateMemoryConflictStatus(input: UpdateMemoryConflictStatusInput): PersistedMemoryConflict | null;
};

export function createMemoryConflictRepository(connection: SQLiteConnection): MemoryConflictRepository {
  const insertMemoryConflict = connection.prepare(`
    INSERT INTO memory_conflicts (
      id,
      memory_a_id,
      memory_b_id,
      conflict_type,
      severity,
      explanation,
      status,
      team_id,
      project_id,
      detected_at,
      resolved_by,
      resolved_at,
      resolution_notes
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    RETURNING ${MEMORY_CONFLICT_COLUMNS};
  `);
  const selectMemoryConflictById = connection.prepare(
    `SELECT ${MEMORY_CONFLICT_COLUMNS} FROM memory_conflicts WHERE id = ? LIMIT 1;`,
  );
  const updateMemoryConflictStatus = connection.prepare(`
    UPDATE memory_conflicts
    SET status = ?, resolved_by = ?, resolved_at = ?, resolution_notes = ?
    WHERE id = ?
    RETURNING ${MEMORY_CONFLICT_COLUMNS};
  `);

  return {
    createMemoryConflict(input: CreateMemoryConflictInput): PersistedMemoryConflict {
      validateMemoryConflictInput(input);

      const row = insertMemoryConflict.get<MemoryConflictRow>(
        input.id,
        input.memoryAId,
        input.memoryBId,
        input.conflictType,
        input.severity,
        input.explanation,
        input.status,
        input.teamId,
        input.projectId ?? null,
        input.detectedAt,
        input.resolvedBy ?? null,
        input.resolvedAt ?? null,
        input.resolutionNotes ?? null,
      );

      if (!row) {
        throw new Error(`Failed to insert memory conflict ${input.id}.`);
      }

      return mapMemoryConflictRow(row);
    },
    getMemoryConflictById(id: string): PersistedMemoryConflict | null {
      assertNonEmptyString(id, "id");
      const row = selectMemoryConflictById.get<MemoryConflictRow>(id);
      return row ? mapMemoryConflictRow(row) : null;
    },
    listMemoryConflicts(options: ListMemoryConflictsOptions = {}): Array<PersistedMemoryConflict> {
      const filters: Array<string> = [];
      const parameters: Array<SQLiteParameter> = [];

      addStringFilter(filters, parameters, "team_id", options.teamId, "teamId");
      addStringFilter(filters, parameters, "project_id", options.projectId, "projectId");
      addStringFilter(filters, parameters, "status", options.status, "status");
      addStringFilter(filters, parameters, "severity", options.severity, "severity");
      addStringFilter(filters, parameters, "conflict_type", options.conflictType, "conflictType");

      if (options.memoryId) {
        assertNonEmptyString(options.memoryId, "memoryId");
        filters.push("(memory_a_id = ? OR memory_b_id = ?)");
        parameters.push(options.memoryId, options.memoryId);
      }

      const whereClause = filters.length > 0 ? `WHERE ${filters.join(" AND ")}` : "";
      const limit = normalizeLimit(options.limit, DEFAULT_LIST_LIMIT);
      const rows = connection
        .prepare(
          `SELECT ${MEMORY_CONFLICT_COLUMNS} FROM memory_conflicts ${whereClause} ORDER BY detected_at DESC LIMIT ?;`,
        )
        .all<MemoryConflictRow>(...parameters, limit);

      return rows.map(mapMemoryConflictRow);
    },
    updateMemoryConflictStatus(input: UpdateMemoryConflictStatusInput): PersistedMemoryConflict | null {
      assertNonEmptyString(input.id, "id");
      const row = updateMemoryConflictStatus.get<MemoryConflictRow>(
        input.status,
        input.resolvedBy ?? null,
        input.resolvedAt ?? null,
        input.resolutionNotes ?? null,
        input.id,
      );

      return row ? mapMemoryConflictRow(row) : null;
    },
  };
}

function mapMemoryConflictRow(row: MemoryConflictRow): PersistedMemoryConflict {
  return {
    conflictType: readMemoryConflictType(row.conflict_type, "memory_conflicts.conflict_type", row.id),
    detectedAt: row.detected_at,
    explanation: row.explanation,
    id: row.id,
    memoryAId: row.memory_a_id,
    memoryBId: row.memory_b_id,
    projectId: row.project_id ?? undefined,
    resolvedAt: row.resolved_at ?? undefined,
    resolvedBy: row.resolved_by ?? undefined,
    resolutionNotes: row.resolution_notes ?? undefined,
    severity: readMemoryConflictSeverity(row.severity, "memory_conflicts.severity", row.id),
    status: readMemoryConflictStatus(row.status, "memory_conflicts.status", row.id),
    teamId: row.team_id,
  };
}

function validateMemoryConflictInput(input: CreateMemoryConflictInput): void {
  assertNonEmptyString(input.id, "id");
  assertNonEmptyString(input.memoryAId, "memoryAId");
  assertNonEmptyString(input.memoryBId, "memoryBId");
  assertNonEmptyString(input.conflictType, "conflictType");
  assertNonEmptyString(input.severity, "severity");
  assertNonEmptyString(input.explanation, "explanation");
  assertNonEmptyString(input.status, "status");
  assertNonEmptyString(input.teamId, "teamId");
  assertNonEmptyString(input.detectedAt, "detectedAt");
}

function addStringFilter(
  filters: Array<string>,
  parameters: Array<SQLiteParameter>,
  columnName: string,
  value: string | undefined,
  fieldName: string,
): void {
  if (!value) {
    return;
  }

  assertNonEmptyString(value, fieldName);
  filters.push(`${columnName} = ?`);
  parameters.push(value);
}
