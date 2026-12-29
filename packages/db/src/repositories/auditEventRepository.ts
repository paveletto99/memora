import type { SQLiteConnection, SQLiteParameter } from "../sqlite.js";
import type { CreateAuditEventInput, ListAuditEventsOptions, PersistedAuditEvent } from "../types.js";
import { assertNonEmptyString, normalizeLimit, parseJsonRecord, stringifyJsonRecord } from "./json.js";
import { readAuditAction, readAuditTargetType } from "./vocabularyColumns.js";

type AuditEventRow = {
  action: string;
  actor_user_id: string;
  created_at: string;
  id: string;
  metadata_json: string | null;
  project_id: string | null;
  target_id: string;
  target_type: string;
  team_id: string;
};

const DEFAULT_LIST_LIMIT = 50;
const AUDIT_EVENT_COLUMNS = `
  id,
  action,
  target_type,
  target_id,
  actor_user_id,
  team_id,
  project_id,
  created_at,
  metadata_json
`;

export type AuditEventRepository = {
  createAuditEvent(input: CreateAuditEventInput): PersistedAuditEvent;
  listAuditEvents(options?: ListAuditEventsOptions): Array<PersistedAuditEvent>;
};

export function createAuditEventRepository(connection: SQLiteConnection): AuditEventRepository {
  const insertAuditEvent = connection.prepare(`
    INSERT INTO audit_events (
      id,
      action,
      target_type,
      target_id,
      actor_user_id,
      team_id,
      project_id,
      created_at,
      metadata_json
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    RETURNING ${AUDIT_EVENT_COLUMNS};
  `);

  return {
    createAuditEvent(input: CreateAuditEventInput): PersistedAuditEvent {
      validateAuditEventInput(input);

      const row = insertAuditEvent.get<AuditEventRow>(
        input.id,
        input.action,
        input.targetType,
        input.targetId,
        input.actorUserId,
        input.teamId,
        input.projectId ?? null,
        input.createdAt,
        stringifyJsonRecord(input.metadata),
      );

      if (!row) {
        throw new Error(`Failed to insert audit event ${input.id}.`);
      }

      return mapAuditEventRow(row);
    },
    listAuditEvents(options: ListAuditEventsOptions = {}): Array<PersistedAuditEvent> {
      const filters: Array<string> = [];
      const parameters: Array<SQLiteParameter> = [];

      addStringFilter(filters, parameters, "team_id", options.teamId, "teamId");
      addStringFilter(filters, parameters, "project_id", options.projectId, "projectId");
      addStringFilter(filters, parameters, "actor_user_id", options.actorUserId, "actorUserId");
      addStringFilter(filters, parameters, "target_type", options.targetType, "targetType");
      addStringFilter(filters, parameters, "target_id", options.targetId, "targetId");
      addStringFilter(filters, parameters, "action", options.action, "action");

      if (options.createdAfter) {
        assertNonEmptyString(options.createdAfter, "createdAfter");
        filters.push("created_at >= ?");
        parameters.push(options.createdAfter);
      }

      const whereClause = filters.length > 0 ? `WHERE ${filters.join(" AND ")}` : "";
      const limit = normalizeLimit(options.limit, DEFAULT_LIST_LIMIT);
      const rows = connection
        .prepare(`SELECT ${AUDIT_EVENT_COLUMNS} FROM audit_events ${whereClause} ORDER BY created_at DESC LIMIT ?;`)
        .all<AuditEventRow>(...parameters, limit);

      return rows.map(mapAuditEventRow);
    },
  };
}

function mapAuditEventRow(row: AuditEventRow): PersistedAuditEvent {
  return {
    action: readAuditAction(row.action, "audit_events.action", row.id),
    actorUserId: row.actor_user_id,
    createdAt: row.created_at,
    id: row.id,
    metadata: parseJsonRecord(row.metadata_json, "metadata"),
    projectId: row.project_id ?? undefined,
    targetId: row.target_id,
    targetType: readAuditTargetType(row.target_type, "audit_events.target_type", row.id),
    teamId: row.team_id,
  };
}

function validateAuditEventInput(input: CreateAuditEventInput): void {
  assertNonEmptyString(input.id, "id");
  assertNonEmptyString(input.action, "action");
  assertNonEmptyString(input.targetType, "targetType");
  assertNonEmptyString(input.targetId, "targetId");
  assertNonEmptyString(input.actorUserId, "actorUserId");
  assertNonEmptyString(input.teamId, "teamId");
  assertNonEmptyString(input.createdAt, "createdAt");

  if (input.projectId) {
    assertNonEmptyString(input.projectId, "projectId");
  }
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
