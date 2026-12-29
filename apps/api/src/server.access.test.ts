import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyMigrations, createDatabaseRepositories, openSQLiteConnection } from "@memora/db";
import type { DatabaseRepositories } from "@memora/db";
import type { ExecutionResult } from "graphql";
import { beforeEach, describe, expect, it } from "vitest";
import { createMemoraGraphqlServer } from "./server.js";
import type { CreatedMemoraGraphqlServer } from "./server.js";

// A team-1 caller limited to project-1. The seeded team-1 records it must not see belong to
// project-2, are private to user-2, or are linked to such records; team-2 records are out of scope.
const CALLER = { projectIds: ["project-1"], teamId: "team-1", userId: "user-1" } as const;
const TIMESTAMP = "2026-05-20T09:00:00.000Z";

let repositories: DatabaseRepositories;
let server: CreatedMemoraGraphqlServer;

beforeEach(async () => {
  const directory = await mkdtemp(join(tmpdir(), "memora-api-access-"));
  const databasePath = join(directory, "memora.sqlite");
  await applyMigrations({ databasePath });
  const connection = await openSQLiteConnection({ databasePath });
  repositories = createDatabaseRepositories(connection);
  server = await createMemoraGraphqlServer({ now: () => new Date(TIMESTAMP), repositories });
  seedRecords(repositories);

  return async () => {
    await server.close();
    connection.close();
    await rm(directory, { force: true, recursive: true });
  };
});

describe("GraphQL scope filtering", () => {
  it("lists only the job runs the caller may see, judged by the artifact or memory they process", async () => {
    const result = await execute(`{ jobRuns(input: { teamId: "team-1" }) { id } }`);

    expect(listedIds(result, "jobRuns")).toEqual(["job-own-unlinked", "job-visible-artifact", "job-visible-memory"]);
  });

  it("returns null for a job run outside the caller's scope", async () => {
    const result = await execute(`{
      visible: jobRun(id: "job-visible-memory") { id }
      privateMemory: jobRun(id: "job-private-memory") { id }
      privateArtifact: jobRun(id: "job-private-artifact") { id }
      otherProject: jobRun(id: "job-other-project") { id }
      otherUser: jobRun(id: "job-other-user-unlinked") { id }
      otherTeam: jobRun(id: "job-other-team") { id }
    }`);

    expect(result).toEqual({
      data: {
        otherProject: null,
        otherTeam: null,
        otherUser: null,
        privateArtifact: null,
        privateMemory: null,
        visible: { id: "job-visible-memory" },
      },
    });
  });

  it("lists and returns only the memory conflicts whose memories the caller may see", async () => {
    const result = await execute(`{
      memoryConflicts(input: { teamId: "team-1" }) { id }
      visible: memoryConflict(id: "conflict-visible") { id }
      privateMemory: memoryConflict(id: "conflict-private-memory") { id }
      otherProject: memoryConflict(id: "conflict-other-project") { id }
    }`);

    expect(result).toEqual({
      data: {
        memoryConflicts: [{ id: "conflict-visible" }],
        otherProject: null,
        privateMemory: null,
        visible: { id: "conflict-visible" },
      },
    });
  });

  it("rejects resolving or dismissing a memory conflict outside the caller's scope and leaves it open", async () => {
    const resolved = await execute(
      `mutation { resolveMemoryConflict(input: { id: "conflict-private-memory" }) { id } }`,
    );
    const dismissed = await execute(
      `mutation { dismissMemoryConflict(input: { id: "conflict-other-project" }) { id } }`,
    );

    expect(errorsOf(resolved)).toEqual([
      {
        code: "UnauthorizedError",
        message: "Caller is not authorized to mutate memory conflict conflict-private-memory.",
      },
    ]);
    expect(errorsOf(dismissed)).toEqual([
      {
        code: "UnauthorizedError",
        message: "Caller is not authorized to mutate memory conflict conflict-other-project.",
      },
    ]);
    expect(repositories.memoryConflicts.getMemoryConflictById("conflict-private-memory")?.status).toBe("open");
    expect(repositories.memoryConflicts.getMemoryConflictById("conflict-other-project")?.status).toBe("open");
  });

  it("lists and returns only the skills of the caller's team and projects", async () => {
    const result = await execute(`{
      skills(input: { ownerTeamId: "team-1" }) { id }
      visible: skill(id: "skill-visible") { id }
      otherProject: skill(id: "skill-other-project") { id }
      otherTeam: skill(id: "skill-other-team") { id }
    }`);

    expect(result).toEqual({
      data: {
        otherProject: null,
        otherTeam: null,
        skills: [{ id: "skill-visible" }],
        visible: { id: "skill-visible" },
      },
    });
  });

  it("lists only the audit events of the caller's projects", async () => {
    const result = await execute(`{ auditEvents(input: { teamId: "team-1" }) { id } }`);

    expect(listedIds(result, "auditEvents")).toEqual(["audit-visible"]);
  });

  it("rejects listing another team's records", async () => {
    const result = await execute(`{ jobRuns(input: { teamId: "team-2" }) { id } }`);

    expect(errorsOf(result)).toEqual([
      { code: "UnauthorizedError", message: "Caller is not authorized for team team-2." },
    ]);
  });
});

function execute(query: string): Promise<ExecutionResult> {
  return server.executeOperation({ caller: CALLER, query });
}

// The ids a list field returned, sorted.
function listedIds(result: ExecutionResult, field: string): Array<string> {
  expect(result.errors).toBeUndefined();
  const records = result.data?.[field];
  expect(Array.isArray(records)).toBe(true);

  return (Array.isArray(records) ? records : [])
    .map((record: unknown) => (typeof record === "object" && record !== null && "id" in record ? record.id : record))
    .filter((id): id is string => typeof id === "string")
    .sort();
}

function errorsOf(result: ExecutionResult): Array<{ code: unknown; message: string }> {
  return (result.errors ?? []).map((error) => ({ code: error.extensions.code, message: error.message }));
}

function seedRecords(repositories: DatabaseRepositories): void {
  const memory = (id: string, overrides: { projectId?: string; visibility?: "private" } = {}) =>
    repositories.memories.createMemory({
      body: `${id} body.`,
      createdAt: TIMESTAMP,
      createdBy: "user-2",
      id,
      projectId: "project-1",
      status: "approved",
      summary: `${id} summary.`,
      teamId: "team-1",
      title: id,
      type: "decision",
      updatedAt: TIMESTAMP,
      visibility: "team",
      ...overrides,
    });
  memory("memory-visible");
  memory("memory-visible-2");
  memory("memory-private", { visibility: "private" });

  const artifact = (id: string, overrides: { suggestedVisibility?: "private" } = {}) =>
    repositories.memoryArtifacts.createMemoryArtifact({
      createdAt: TIMESTAMP,
      createdBy: "user-2",
      id,
      projectId: "project-1",
      rawTextPath: `artifacts/${id}.md`,
      sourceType: "manual_note",
      suggestedVisibility: "team",
      teamId: "team-1",
      title: id,
      updatedAt: TIMESTAMP,
      ...overrides,
    });
  artifact("artifact-visible");
  artifact("artifact-private", { suggestedVisibility: "private" });

  const job = (
    id: string,
    overrides: {
      createdBy?: string;
      memoryId?: string;
      projectId?: string;
      sourceArtifactId?: string;
      teamId?: string;
    },
  ) =>
    repositories.jobRuns.createJobRun({
      attempts: 0,
      createdBy: "user-2",
      id,
      maxAttempts: 3,
      queuedAt: TIMESTAMP,
      status: "queued",
      teamId: "team-1",
      type: overrides.sourceArtifactId ? "memory_candidate_extraction" : "memory_chunking",
      ...overrides,
    });
  job("job-visible-memory", { memoryId: "memory-visible" });
  job("job-private-memory", { memoryId: "memory-private" });
  job("job-visible-artifact", { sourceArtifactId: "artifact-visible" });
  job("job-private-artifact", { sourceArtifactId: "artifact-private" });
  job("job-other-project", { memoryId: "memory-visible", projectId: "project-2" });
  job("job-own-unlinked", { createdBy: CALLER.userId });
  job("job-other-user-unlinked", {});
  job("job-other-team", { createdBy: CALLER.userId, teamId: "team-2" });

  const conflict = (id: string, overrides: { memoryBId?: string; projectId?: string } = {}) =>
    repositories.memoryConflicts.createMemoryConflict({
      conflictType: "ambiguous_guidance",
      detectedAt: TIMESTAMP,
      explanation: `${id} needs review.`,
      id,
      memoryAId: "memory-visible",
      memoryBId: "memory-visible-2",
      projectId: "project-1",
      severity: "medium",
      status: "open",
      teamId: "team-1",
      ...overrides,
    });
  conflict("conflict-visible");
  conflict("conflict-private-memory", { memoryBId: "memory-private" });
  conflict("conflict-other-project", { projectId: "project-2" });

  const skill = (id: string, overrides: { ownerTeamId?: string; projectId?: string } = {}) =>
    repositories.skills.createSkill({
      createdAt: TIMESTAMP,
      createdBy: "user-2",
      description: `${id} description.`,
      id,
      name: id,
      ownerTeamId: "team-1",
      projectId: "project-1",
      promptTemplate: `${id} prompt.`,
      requiredTools: [],
      sourceMemoryIds: ["memory-visible"],
      status: "draft",
      updatedAt: TIMESTAMP,
      version: "0.1.0",
      ...overrides,
    });
  skill("skill-visible");
  skill("skill-other-project", { projectId: "project-2" });
  skill("skill-other-team", { ownerTeamId: "team-2" });

  const auditEvent = (id: string, projectId: string) =>
    repositories.auditEvents.createAuditEvent({
      action: "memory_candidate_approved",
      actorUserId: "user-2",
      createdAt: TIMESTAMP,
      id,
      projectId,
      targetId: "memory-visible",
      targetType: "memory",
      teamId: "team-1",
    });
  auditEvent("audit-visible", "project-1");
  auditEvent("audit-other-project", "project-2");
}
