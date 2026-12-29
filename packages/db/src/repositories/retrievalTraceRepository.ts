import type { SQLiteConnection, SQLiteParameter } from "../sqlite.js";
import type {
  CreateRetrievalTraceInput,
  ListRetrievalTracesOptions,
  PersistedRetrievalTrace,
  RetrievalTraceMetadata,
} from "../types.js";
import {
  assertNonEmptyString,
  normalizeLimit,
  parseJsonArray,
  parseJsonRecord,
  stringifyJsonArray,
  stringifyJsonRecord,
} from "./json.js";

type RetrievalTraceRow = {
  caller_user_id: string;
  created_at: string;
  dense_result_ids_json: string;
  final_memory_ids_json: string;
  fused_result_ids_json: string;
  id: string;
  lexical_result_ids_json: string;
  metadata_json: string | null;
  omitted_json: string;
  project_ids_json: string | null;
  query: string;
  team_id: string;
};

const DEFAULT_LIST_LIMIT = 50;
const RETRIEVAL_TRACE_COLUMNS = `
  id,
  query,
  caller_user_id,
  team_id,
  project_ids_json,
  lexical_result_ids_json,
  dense_result_ids_json,
  fused_result_ids_json,
  final_memory_ids_json,
  metadata_json,
  omitted_json,
  created_at
`;

export type RetrievalTraceRepository = {
  createRetrievalTrace(input: CreateRetrievalTraceInput): PersistedRetrievalTrace;
  getRetrievalTraceById(id: string): PersistedRetrievalTrace | null;
  listRetrievalTraces(options?: ListRetrievalTracesOptions): Array<PersistedRetrievalTrace>;
};

export function createRetrievalTraceRepository(connection: SQLiteConnection): RetrievalTraceRepository {
  const insertRetrievalTrace = connection.prepare(`
    INSERT INTO retrieval_traces (
      id,
      query,
      caller_user_id,
      team_id,
      project_ids_json,
      lexical_result_ids_json,
      dense_result_ids_json,
      fused_result_ids_json,
      final_memory_ids_json,
      metadata_json,
      omitted_json,
      created_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    RETURNING ${RETRIEVAL_TRACE_COLUMNS};
  `);
  const selectRetrievalTraceById = connection.prepare(
    `SELECT ${RETRIEVAL_TRACE_COLUMNS} FROM retrieval_traces WHERE id = ? LIMIT 1;`,
  );

  return {
    createRetrievalTrace(input: CreateRetrievalTraceInput): PersistedRetrievalTrace {
      validateRetrievalTraceInput(input);

      const row = insertRetrievalTrace.get<RetrievalTraceRow>(
        input.id,
        input.query,
        input.callerUserId,
        input.teamId,
        input.projectIds ? stringifyJsonArray(input.projectIds, "projectIds") : null,
        stringifyJsonArray(input.lexicalResultIds, "lexicalResultIds"),
        stringifyJsonArray(input.denseResultIds, "denseResultIds"),
        stringifyJsonArray(input.fusedResultIds, "fusedResultIds"),
        stringifyJsonArray(input.finalMemoryIds, "finalMemoryIds"),
        stringifyJsonRecord(input.metadata),
        JSON.stringify(input.omitted),
        input.createdAt,
      );

      if (!row) {
        throw new Error(`Failed to insert retrieval trace ${input.id}.`);
      }

      return mapRetrievalTraceRow(row);
    },
    getRetrievalTraceById(id: string): PersistedRetrievalTrace | null {
      assertNonEmptyString(id, "id");
      const row = selectRetrievalTraceById.get<RetrievalTraceRow>(id);
      return row ? mapRetrievalTraceRow(row) : null;
    },
    listRetrievalTraces(options: ListRetrievalTracesOptions = {}): Array<PersistedRetrievalTrace> {
      const filters: Array<string> = [];
      const parameters: Array<SQLiteParameter> = [];

      addStringFilter(filters, parameters, "team_id", options.teamId, "teamId");
      addStringFilter(filters, parameters, "caller_user_id", options.callerUserId, "callerUserId");

      if (options.projectId) {
        assertNonEmptyString(options.projectId, "projectId");
        filters.push("project_ids_json LIKE ?");
        parameters.push(`%"${options.projectId}"%`);
      }

      if (options.createdAfter) {
        assertNonEmptyString(options.createdAfter, "createdAfter");
        filters.push("created_at >= ?");
        parameters.push(options.createdAfter);
      }

      const whereClause = filters.length > 0 ? `WHERE ${filters.join(" AND ")}` : "";
      const limit = normalizeLimit(options.limit, DEFAULT_LIST_LIMIT);
      const rows = connection
        .prepare(
          `SELECT ${RETRIEVAL_TRACE_COLUMNS} FROM retrieval_traces ${whereClause} ORDER BY created_at DESC LIMIT ?;`,
        )
        .all<RetrievalTraceRow>(...parameters, limit);

      return rows.map(mapRetrievalTraceRow);
    },
  };
}

function mapRetrievalTraceRow(row: RetrievalTraceRow): PersistedRetrievalTrace {
  const omitted = parseJsonRecord(row.omitted_json, "omitted") ?? {};
  return {
    callerUserId: row.caller_user_id,
    createdAt: row.created_at,
    denseResultIds: parseJsonArray(row.dense_result_ids_json, "denseResultIds"),
    finalMemoryIds: parseJsonArray(row.final_memory_ids_json, "finalMemoryIds"),
    fusedResultIds: parseJsonArray(row.fused_result_ids_json, "fusedResultIds"),
    id: row.id,
    lexicalResultIds: parseJsonArray(row.lexical_result_ids_json, "lexicalResultIds"),
    metadata: parseRetrievalTraceMetadata(row.metadata_json),
    omitted: {
      duplicate: Number(omitted.duplicate ?? 0),
      lowScore: Number(omitted.lowScore ?? 0),
      stale: Number(omitted.stale ?? 0),
      unauthorized: Number(omitted.unauthorized ?? 0),
    },
    projectIds: row.project_ids_json ? parseJsonArray(row.project_ids_json, "projectIds") : undefined,
    query: row.query,
    teamId: row.team_id,
  };
}

function parseRetrievalTraceMetadata(value: string | null): RetrievalTraceMetadata | undefined {
  const metadata = parseJsonRecord(value, "metadata");
  if (!metadata) {
    return undefined;
  }

  return {
    denseResultCount: readOptionalNumber(metadata, "denseResultCount"),
    denseWeight: readOptionalNumber(metadata, "denseWeight"),
    exactnessScore: readOptionalNumber(metadata, "exactnessScore"),
    finalMemoryCount: readOptionalNumber(metadata, "finalMemoryCount"),
    fusedResultCount: readOptionalNumber(metadata, "fusedResultCount"),
    intent: readOptionalString(metadata, "intent"),
    lexicalResultCount: readOptionalNumber(metadata, "lexicalResultCount"),
    lexicalWeight: readOptionalNumber(metadata, "lexicalWeight"),
    semanticScore: readOptionalNumber(metadata, "semanticScore"),
  };
}

function readOptionalNumber(metadata: Record<string, unknown>, key: string): number | undefined {
  const value = metadata[key];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function readOptionalString(metadata: Record<string, unknown>, key: string): string | undefined {
  const value = metadata[key];
  return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}

function validateRetrievalTraceInput(input: CreateRetrievalTraceInput): void {
  assertNonEmptyString(input.id, "id");
  assertNonEmptyString(input.query, "query");
  assertNonEmptyString(input.callerUserId, "callerUserId");
  assertNonEmptyString(input.teamId, "teamId");
  assertNonEmptyString(input.createdAt, "createdAt");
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
