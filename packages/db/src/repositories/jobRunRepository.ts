import type { SQLiteConnection, SQLiteParameter } from "../sqlite.js";
import type { CreateJobRunInput, ListJobRunsOptions, PersistedJobRun, UpdateJobRunStatusInput } from "../types.js";
import { assertNonEmptyString, normalizeLimit, parseJsonRecord, stringifyJsonRecord } from "./json.js";
import { readJobRunStatus, readJobRunType } from "./vocabularyColumns.js";

type JobRunRow = {
  attempts: number;
  created_by: string | null;
  error_message: string | null;
  finished_at: string | null;
  id: string;
  max_attempts: number;
  memory_id: string | null;
  metadata_json: string | null;
  project_id: string | null;
  queued_at: string;
  skill_id: string | null;
  source_artifact_id: string | null;
  started_at: string | null;
  status: string;
  team_id: string;
  type: string;
};

const DEFAULT_LIST_LIMIT = 50;
const JOB_RUN_COLUMNS = `
  id,
  type,
  status,
  team_id,
  project_id,
  source_artifact_id,
  memory_id,
  skill_id,
  created_by,
  queued_at,
  started_at,
  finished_at,
  attempts,
  max_attempts,
  error_message,
  metadata_json
`;

export type JobRunRepository = {
  createJobRun(input: CreateJobRunInput): PersistedJobRun;
  getJobRunById(id: string): PersistedJobRun | null;
  listJobRuns(options?: ListJobRunsOptions): Array<PersistedJobRun>;
  updateJobRunStatus(input: UpdateJobRunStatusInput): PersistedJobRun | null;
};

export function createJobRunRepository(connection: SQLiteConnection): JobRunRepository {
  const insertJobRun = connection.prepare(`
    INSERT INTO job_runs (
      id,
      type,
      status,
      team_id,
      project_id,
      source_artifact_id,
      memory_id,
      skill_id,
      created_by,
      queued_at,
      started_at,
      finished_at,
      attempts,
      max_attempts,
      error_message,
      metadata_json
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    RETURNING ${JOB_RUN_COLUMNS};
  `);
  const selectJobRunById = connection.prepare(`SELECT ${JOB_RUN_COLUMNS} FROM job_runs WHERE id = ? LIMIT 1;`);
  const updateJobRunStatus = connection.prepare(`
    UPDATE job_runs
    SET status = ?, started_at = ?, finished_at = ?, attempts = COALESCE(?, attempts), error_message = ?, metadata_json = COALESCE(?, metadata_json)
    WHERE id = ?
    RETURNING ${JOB_RUN_COLUMNS};
  `);

  return {
    createJobRun(input: CreateJobRunInput): PersistedJobRun {
      validateJobRunInput(input);

      const row = insertJobRun.get<JobRunRow>(
        input.id,
        input.type,
        input.status,
        input.teamId,
        input.projectId ?? null,
        input.sourceArtifactId ?? null,
        input.memoryId ?? null,
        input.skillId ?? null,
        input.createdBy ?? null,
        input.queuedAt,
        input.startedAt ?? null,
        input.finishedAt ?? null,
        input.attempts,
        input.maxAttempts,
        input.errorMessage ?? null,
        stringifyJsonRecord(input.metadata),
      );

      if (!row) {
        throw new Error(`Failed to insert job run ${input.id}.`);
      }

      return mapJobRunRow(row);
    },
    getJobRunById(id: string): PersistedJobRun | null {
      assertNonEmptyString(id, "id");
      const row = selectJobRunById.get<JobRunRow>(id);
      return row ? mapJobRunRow(row) : null;
    },
    listJobRuns(options: ListJobRunsOptions = {}): Array<PersistedJobRun> {
      const filters: Array<string> = [];
      const parameters: Array<SQLiteParameter> = [];

      addStringFilter(filters, parameters, "team_id", options.teamId, "teamId");
      addStringFilter(filters, parameters, "project_id", options.projectId, "projectId");
      addStringFilter(filters, parameters, "source_artifact_id", options.sourceArtifactId, "sourceArtifactId");
      addStringFilter(filters, parameters, "memory_id", options.memoryId, "memoryId");
      addStringFilter(filters, parameters, "type", options.type, "type");
      addStringFilter(filters, parameters, "status", options.status, "status");

      const whereClause = filters.length > 0 ? `WHERE ${filters.join(" AND ")}` : "";
      const limit = normalizeLimit(options.limit, DEFAULT_LIST_LIMIT);
      const rows = connection
        .prepare(`SELECT ${JOB_RUN_COLUMNS} FROM job_runs ${whereClause} ORDER BY queued_at DESC LIMIT ?;`)
        .all<JobRunRow>(...parameters, limit);

      return rows.map(mapJobRunRow);
    },
    updateJobRunStatus(input: UpdateJobRunStatusInput): PersistedJobRun | null {
      assertNonEmptyString(input.id, "id");
      const row = updateJobRunStatus.get<JobRunRow>(
        input.status,
        input.startedAt ?? null,
        input.finishedAt ?? null,
        input.attempts ?? null,
        input.errorMessage ?? null,
        stringifyJsonRecord(input.metadata),
        input.id,
      );

      return row ? mapJobRunRow(row) : null;
    },
  };
}

function mapJobRunRow(row: JobRunRow): PersistedJobRun {
  return {
    attempts: row.attempts,
    createdBy: row.created_by ?? undefined,
    errorMessage: row.error_message ?? undefined,
    finishedAt: row.finished_at ?? undefined,
    id: row.id,
    maxAttempts: row.max_attempts,
    memoryId: row.memory_id ?? undefined,
    metadata: parseJsonRecord(row.metadata_json, "metadata"),
    projectId: row.project_id ?? undefined,
    queuedAt: row.queued_at,
    skillId: row.skill_id ?? undefined,
    sourceArtifactId: row.source_artifact_id ?? undefined,
    startedAt: row.started_at ?? undefined,
    status: readJobRunStatus(row.status, "job_runs.status", row.id),
    teamId: row.team_id,
    type: readJobRunType(row.type, "job_runs.type", row.id),
  };
}

function validateJobRunInput(input: CreateJobRunInput): void {
  assertNonEmptyString(input.id, "id");
  assertNonEmptyString(input.type, "type");
  assertNonEmptyString(input.status, "status");
  assertNonEmptyString(input.teamId, "teamId");
  assertNonEmptyString(input.queuedAt, "queuedAt");

  if (!Number.isInteger(input.attempts) || input.attempts < 0) {
    throw new Error("attempts must be a non-negative integer.");
  }

  if (!Number.isInteger(input.maxAttempts) || input.maxAttempts <= 0) {
    throw new Error("maxAttempts must be a positive integer.");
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
