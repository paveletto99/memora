import type { SQLiteConnection, SQLiteParameter } from "../sqlite.js";
import type {
  ApproveSkillVersionInput,
  ApproveSkillVersionResult,
  CreateSkillInput,
  ListSkillsOptions,
  PersistedSkill,
  UpdateSkillStatusInput,
} from "../types.js";
import { assertNonEmptyString, normalizeLimit, parseJsonArray, stringifyJsonArray } from "./json.js";
import { readSkillStatus } from "./vocabularyColumns.js";

type SkillRow = {
  approved_at: string | null;
  approved_by: string | null;
  created_at: string;
  created_by: string;
  deprecated_at: string | null;
  description: string;
  id: string;
  is_latest_approved: number;
  name: string;
  owner_team_id: string;
  parent_skill_id: string | null;
  project_id: string | null;
  prompt_template: string;
  required_tools_json: string;
  review_notes: string | null;
  source_memory_ids_json: string;
  status: string;
  supersedes_skill_id: string | null;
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
  deprecated_at,
  parent_skill_id,
  supersedes_skill_id,
  review_notes,
  is_latest_approved
`;

export type SkillRepository = {
  approveSkillVersion(input: ApproveSkillVersionInput): ApproveSkillVersionResult | null;
  createSkill(input: CreateSkillInput): PersistedSkill;
  getSkillById(id: string): PersistedSkill | null;
  listSkills(options?: ListSkillsOptions): Array<PersistedSkill>;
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
      deprecated_at,
      parent_skill_id,
      supersedes_skill_id,
      review_notes,
      is_latest_approved
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    RETURNING ${SKILL_COLUMNS};
  `);
  const selectSkillById = connection.prepare(`SELECT ${SKILL_COLUMNS} FROM skills WHERE id = ? LIMIT 1;`);
  const updateSkillStatus = connection.prepare(`
    UPDATE skills
    SET
      status = ?,
      updated_at = ?,
      approved_by = COALESCE(?, approved_by),
      approved_at = COALESCE(?, approved_at),
      deprecated_at = COALESCE(?, deprecated_at),
      review_notes = COALESCE(?, review_notes),
      is_latest_approved = ?
    WHERE id = ?
    RETURNING ${SKILL_COLUMNS};
  `);
  const clearLatestApprovedForParent = connection.prepare(`
    UPDATE skills
    SET is_latest_approved = 0
    WHERE parent_skill_id = ? AND id <> ?;
  `);
  const approveSkill = connection.prepare(`
    UPDATE skills
    SET
      status = 'approved',
      updated_at = ?,
      approved_by = ?,
      approved_at = ?,
      review_notes = COALESCE(?, review_notes),
      is_latest_approved = 1
    WHERE id = ?
    RETURNING ${SKILL_COLUMNS};
  `);
  const deprecateSupersededSkill = connection.prepare(`
    UPDATE skills
    SET
      status = CASE WHEN status = 'approved' THEN 'deprecated' ELSE status END,
      updated_at = ?,
      deprecated_at = COALESCE(deprecated_at, ?),
      is_latest_approved = 0
    WHERE id = ?
    RETURNING ${SKILL_COLUMNS};
  `);

  return {
    approveSkillVersion(input: ApproveSkillVersionInput): ApproveSkillVersionResult | null {
      assertNonEmptyString(input.id, "id");
      assertNonEmptyString(input.approvedAt, "approvedAt");
      assertNonEmptyString(input.approvedBy, "approvedBy");
      assertNonEmptyString(input.updatedAt, "updatedAt");

      return connection.transaction(() => {
        const currentSkill = selectSkillById.get<SkillRow>(input.id);
        if (!currentSkill) {
          return null;
        }

        const mappedCurrentSkill = mapSkillRow(currentSkill);
        clearLatestApprovedForParent.run(mappedCurrentSkill.parentSkillId, mappedCurrentSkill.id);

        const supersededSkillId = input.supersededSkillId ?? mappedCurrentSkill.supersedesSkillId;
        const deprecatedSkillRow = supersededSkillId
          ? deprecateSupersededSkill.get<SkillRow>(input.updatedAt, input.updatedAt, supersededSkillId)
          : undefined;
        const approvedSkillRow = approveSkill.get<SkillRow>(
          input.updatedAt,
          input.approvedBy,
          input.approvedAt,
          input.reviewNotes ?? null,
          input.id,
        );

        if (!approvedSkillRow) {
          return null;
        }

        return {
          approvedSkill: mapSkillRow(approvedSkillRow),
          deprecatedSkill: deprecatedSkillRow ? mapSkillRow(deprecatedSkillRow) : undefined,
        };
      });
    },
    createSkill(input: CreateSkillInput): PersistedSkill {
      validateSkillInput(input);

      const parentSkillId = input.parentSkillId ?? input.id;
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
        parentSkillId,
        input.supersedesSkillId ?? null,
        input.reviewNotes ?? null,
        input.isLatestApproved === true ? 1 : 0,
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
    listSkills(options: ListSkillsOptions = {}): Array<PersistedSkill> {
      const filters: Array<string> = [];
      const parameters: Array<SQLiteParameter> = [];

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

      if (options.projectIds && options.projectIds.length > 0) {
        for (const projectId of options.projectIds) {
          assertNonEmptyString(projectId, "projectIds");
        }
        filters.push(`(project_id IS NULL OR project_id IN (${options.projectIds.map(() => "?").join(", ")}))`);
        parameters.push(...options.projectIds);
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

      if (options.parentSkillId) {
        assertNonEmptyString(options.parentSkillId, "parentSkillId");
        filters.push("parent_skill_id = ?");
        parameters.push(options.parentSkillId);
      }

      if (options.supersedesSkillId) {
        assertNonEmptyString(options.supersedesSkillId, "supersedesSkillId");
        filters.push("supersedes_skill_id = ?");
        parameters.push(options.supersedesSkillId);
      }

      if (options.isLatestApproved !== undefined) {
        filters.push("is_latest_approved = ?");
        parameters.push(options.isLatestApproved ? 1 : 0);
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
        input.reviewNotes ?? null,
        input.isLatestApproved === true ? 1 : 0,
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
    isLatestApproved: row.is_latest_approved === 1,
    name: row.name,
    ownerTeamId: row.owner_team_id,
    parentSkillId: row.parent_skill_id ?? row.id,
    projectId: row.project_id ?? undefined,
    promptTemplate: row.prompt_template,
    requiredTools: parseJsonArray(row.required_tools_json, "requiredTools"),
    reviewNotes: row.review_notes ?? undefined,
    sourceMemoryIds: parseJsonArray(row.source_memory_ids_json, "sourceMemoryIds"),
    status: readSkillStatus(row.status, "skills.status", row.id),
    supersedesSkillId: row.supersedes_skill_id ?? undefined,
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
