import type { SQLiteConnection, SQLiteParameter } from "../sqlite.js";
import type { CreateSkillInput, ListSkillsOptions, PersistedSkill, UpdateSkillStatusInput } from "../types.js";
import { assertNonEmptyString, normalizeLimit, parseJsonArray, stringifyJsonArray } from "./json.js";

type SkillRow = {
  approved_at: string | null;
  approved_by: string | null;
  created_at: string;
  created_by: string;
  deprecated_at: string | null;
  description: string;
  id: string;
  name: string;
  owner_team_id: string;
  project_id: string | null;
  prompt_template: string;
  required_tools_json: string;
  source_memory_ids_json: string;
  status: PersistedSkill["status"];
  updated_at: string;
  version: string;
};

const DEFAULT_LIST_LIMIT = 50;
const SKILL_COLUMNS = `
  id,
  name,
  version,
  description,
  prompt_template,
  required_tools_json,
  source_memory_ids_json,
  owner_team_id,
  project_id,
  status,
  created_by,
  created_at,
  updated_at,
  approved_by,
  approved_at,
  deprecated_at
`;

export type SkillRepository = {
  createSkill(input: CreateSkillInput): PersistedSkill;
  getSkillById(id: string): PersistedSkill | null;
  listSkills(options?: ListSkillsOptions): PersistedSkill[];
  updateSkillStatus(input: UpdateSkillStatusInput): PersistedSkill | null;
};

export function createSkillRepository(connection: SQLiteConnection): SkillRepository {
  const insertSkill = connection.prepare(`
    INSERT INTO skills (
      id,
      name,
      version,
      description,
      prompt_template,
      required_tools_json,
      source_memory_ids_json,
      owner_team_id,
      project_id,
      status,
      created_by,
      created_at,
      updated_at,
      approved_by,
      approved_at,
      deprecated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    RETURNING ${SKILL_COLUMNS};
  `);
  const selectSkillById = connection.prepare(`SELECT ${SKILL_COLUMNS} FROM skills WHERE id = ? LIMIT 1;`);
  const updateSkillStatus = connection.prepare(`
    UPDATE skills
    SET status = ?, updated_at = ?, approved_by = ?, approved_at = ?, deprecated_at = ?
    WHERE id = ?
    RETURNING ${SKILL_COLUMNS};
  `);

  return {
    createSkill(input: CreateSkillInput): PersistedSkill {
      validateSkillInput(input);

      const row = insertSkill.get<SkillRow>(
        input.id,
        input.name,
        input.version,
        input.description,
        input.promptTemplate,
        stringifyJsonArray(input.requiredTools, "requiredTools"),
        stringifyJsonArray(input.sourceMemoryIds, "sourceMemoryIds"),
        input.ownerTeamId,
        input.projectId ?? null,
        input.status,
        input.createdBy,
        input.createdAt,
        input.updatedAt,
        input.approvedBy ?? null,
        input.approvedAt ?? null,
        input.deprecatedAt ?? null,
      );

      if (!row) {
        throw new Error(`Failed to insert skill ${input.id}.`);
      }

      return mapSkillRow(row);
    },
    getSkillById(id: string): PersistedSkill | null {
      assertNonEmptyString(id, "id");
      const row = selectSkillById.get<SkillRow>(id);
      return row ? mapSkillRow(row) : null;
    },
    listSkills(options: ListSkillsOptions = {}): PersistedSkill[] {
      const filters: string[] = [];
      const parameters: SQLiteParameter[] = [];

      if (options.ownerTeamId) {
        assertNonEmptyString(options.ownerTeamId, "ownerTeamId");
        filters.push("owner_team_id = ?");
        parameters.push(options.ownerTeamId);
      }

      if (options.projectId) {
        assertNonEmptyString(options.projectId, "projectId");
        filters.push("project_id = ?");
        parameters.push(options.projectId);
      }

      if (options.status) {
        filters.push("status = ?");
        parameters.push(options.status);
      }

      if (options.name) {
        assertNonEmptyString(options.name, "name");
        filters.push("name = ?");
        parameters.push(options.name);
      }

      const whereClause = filters.length > 0 ? `WHERE ${filters.join(" AND ")}` : "";
      const limit = normalizeLimit(options.limit, DEFAULT_LIST_LIMIT);
      const rows = connection
        .prepare(`SELECT ${SKILL_COLUMNS} FROM skills ${whereClause} ORDER BY updated_at DESC LIMIT ?;`)
        .all<SkillRow>(...parameters, limit);

      return rows.map(mapSkillRow);
    },
    updateSkillStatus(input: UpdateSkillStatusInput): PersistedSkill | null {
      assertNonEmptyString(input.id, "id");
      assertNonEmptyString(input.updatedAt, "updatedAt");

      const row = updateSkillStatus.get<SkillRow>(
        input.status,
        input.updatedAt,
        input.approvedBy ?? null,
        input.approvedAt ?? null,
        input.deprecatedAt ?? null,
        input.id,
      );

      return row ? mapSkillRow(row) : null;
    },
  };
}

function mapSkillRow(row: SkillRow): PersistedSkill {
  return {
    approvedAt: row.approved_at ?? undefined,
    approvedBy: row.approved_by ?? undefined,
    createdAt: row.created_at,
    createdBy: row.created_by,
    deprecatedAt: row.deprecated_at ?? undefined,
    description: row.description,
    id: row.id,
    name: row.name,
    ownerTeamId: row.owner_team_id,
    projectId: row.project_id ?? undefined,
    promptTemplate: row.prompt_template,
    requiredTools: parseJsonArray(row.required_tools_json, "requiredTools"),
    sourceMemoryIds: parseJsonArray(row.source_memory_ids_json, "sourceMemoryIds"),
    status: row.status,
    updatedAt: row.updated_at,
    version: row.version,
  };
}

function validateSkillInput(input: CreateSkillInput): void {
  assertNonEmptyString(input.id, "id");
  assertNonEmptyString(input.name, "name");
  assertNonEmptyString(input.version, "version");
  assertNonEmptyString(input.description, "description");
  assertNonEmptyString(input.promptTemplate, "promptTemplate");
  assertNonEmptyString(input.ownerTeamId, "ownerTeamId");
  assertNonEmptyString(input.status, "status");
  assertNonEmptyString(input.createdBy, "createdBy");
  assertNonEmptyString(input.createdAt, "createdAt");
  assertNonEmptyString(input.updatedAt, "updatedAt");

  if (input.projectId) {
    assertNonEmptyString(input.projectId, "projectId");
  }
}
