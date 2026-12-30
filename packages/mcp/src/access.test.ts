import {
  createMemoryArtifactRepository,
  createMemoryChunkRepository,
  createMemoryConflictRepository,
  createMemoryRepository,
  createRetrievalTraceRepository,
  createSkillRepository,
  loadMigrations,
  openSQLiteConnection,
} from "@memora/db";
import type { CreateMemoryInput, CreateSkillInput, SQLiteConnection } from "@memora/db";
import { Predicate } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMemoraMcpServices } from "./server.js";
import type { CallerIdentity } from "./server.js";
import { MEMORY_SCAN_LIMIT } from "./tools.js";

// An agent in team-1 limited to project-1. The seeded team-1 records it must not reach belong to
// project-2 or are private to another user; team-2 records are out of scope.
const CALLER = { projectIds: ["project-1"], teamId: "team-1", userId: "agent-1" } as const;
const NOW = "2026-05-25T12:00:00.000Z";
const TIMESTAMP = "2026-05-20T09:00:00.000Z";

let connection: SQLiteConnection;
let repositories: ReturnType<typeof createRepositories>;
let services: ReturnType<typeof createMemoraMcpServices>;

beforeEach(async () => {
  connection = await openSQLiteConnection({ databasePath: ":memory:" });
  for (const migration of await loadMigrations()) {
    connection.exec(migration.sql);
  }

  repositories = createRepositories(connection);
  services = servicesOver(repositories);
  seedRecords(repositories);
});

afterEach(() => {
  connection.close();
});

describe("MCP scope checks", () => {
  it("create_memory_candidate rejects another team, another project, and inaccessible source artifacts", () => {
    const candidate = { sourceArtifactId: "artifact-visible", teamId: "team-1", visibility: "team" } as const;

    expect(failureOf(() => services.createMemoryCandidate({ ...candidate, teamId: "team-2" }))).toEqual({
      message: "Caller is not authorized for team team-2.",
      tag: "UnauthorizedError",
    });
    expect(failureOf(() => services.createMemoryCandidate({ ...candidate, projectId: "project-2" }))).toEqual({
      message: "Caller is not authorized for project project-2.",
      tag: "UnauthorizedError",
    });
    expect(
      failureOf(() => services.createMemoryCandidate({ ...candidate, sourceArtifactId: "artifact-private" })),
    ).toEqual({
      message: "Caller is not authorized to access memory artifact artifact-private.",
      tag: "UnauthorizedError",
    });
    expect(
      failureOf(() => services.createMemoryCandidate({ ...candidate, sourceArtifactId: "artifact-other-project" })),
    ).toEqual({
      message: "Caller is not authorized for project project-2.",
      tag: "UnauthorizedError",
    });
    expect(repositories.memories.listMemories({ status: "draft", teamId: "team-1" })).toEqual([]);
  });

  it("get_memory_artifact rejects artifacts of another team or project and other users' private artifacts", () => {
    expect(failureOf(() => services.getMemoryArtifact({ artifactId: "artifact-other-team" }))).toEqual({
      message: "Caller is not authorized for team team-2.",
      tag: "UnauthorizedError",
    });
    expect(failureOf(() => services.getMemoryArtifact({ artifactId: "artifact-other-project" }))).toEqual({
      message: "Caller is not authorized for project project-2.",
      tag: "UnauthorizedError",
    });
    expect(failureOf(() => services.getMemoryArtifact({ artifactId: "artifact-private" }))).toEqual({
      message: "Caller is not authorized to access memory artifact artifact-private.",
      tag: "UnauthorizedError",
    });
    expect(services.getMemoryArtifact({ artifactId: "artifact-visible" }).artifact.id).toBe("artifact-visible");
  });

  it("the project memories resource rejects another team or project and lists only memories the caller may use", () => {
    expect(failureOf(() => services.getProjectMemoriesResource({ projectId: "project-1", teamId: "team-2" }))).toEqual({
      message: "Caller is not authorized for team team-2.",
      tag: "UnauthorizedError",
    });
    expect(failureOf(() => services.getProjectMemoriesResource({ projectId: "project-2", teamId: "team-1" }))).toEqual({
      message: "Caller is not authorized for project project-2.",
      tag: "UnauthorizedError",
    });

    const resource = services.getProjectMemoriesResource({ projectId: "project-1", teamId: "team-1" });

    expect(resource.memories.map((memory) => memory.id).sort()).toEqual([
      "memory-replacement",
      "memory-visible",
      "memory-visible-prompt",
    ]);
  });

  it("the skill resource rejects skills of another team or project", () => {
    expect(failureOf(() => services.getSkillResource({ skillId: "skill-other-project" }))).toEqual({
      message: "Caller is not authorized for project project-2.",
      tag: "UnauthorizedError",
    });
    expect(failureOf(() => services.getSkillResource({ skillId: "skill-other-team" }))).toEqual({
      message: "Caller is not authorized for team team-2.",
      tag: "UnauthorizedError",
    });
    expect(services.getSkillResource({ skillId: "skill-visible" }).skill.id).toBe("skill-visible");
  });

  it("get_skill_prompt by name returns the caller's skill however many newer skills of that name other projects have", () => {
    for (let index = 0; index < MEMORY_SCAN_LIMIT; index++) {
      repositories.skills.createSkill({
        approvedAt: NOW,
        approvedBy: "reviewer-1",
        createdAt: NOW,
        createdBy: "another-agent",
        description: "Another project's release checklist.",
        id: `skill-other-project-${index}`,
        isLatestApproved: true,
        name: "skill-visible",
        ownerTeamId: "team-1",
        projectId: "project-2",
        promptTemplate: "Another project's release checklist.",
        requiredTools: [],
        sourceMemoryIds: [],
        status: "approved",
        updatedAt: NOW,
        version: `2.0.${index}`,
      });
    }

    expect(services.getSkillPrompt({ skillName: "skill-visible" }).skillId).toBe("skill-visible");
  });

  it("get_skill_prompt rejects prompt-pattern memories the caller may not see when no skill storage is configured", () => {
    const { skills: _skills, ...withoutSkills } = repositories;
    const memoryOnlyServices = servicesOver(withoutSkills);

    expect(failureOf(() => memoryOnlyServices.getSkillPrompt({ skillId: "memory-private-prompt" }))).toEqual({
      message: "Caller is not authorized to access memory memory-private-prompt.",
      tag: "UnauthorizedError",
    });
    expect(failureOf(() => memoryOnlyServices.getSkillPrompt({ skillId: "memory-other-project-prompt" }))).toEqual({
      message: "Caller is not authorized to access memory memory-other-project-prompt.",
      tag: "UnauthorizedError",
    });
    expect(memoryOnlyServices.getSkillPrompt({ skillId: "memory-visible-prompt" }).skillId).toBe(
      "memory-visible-prompt",
    );
  });

  it("list_memory_conflicts and suggest_skill_from_memories reject another project", () => {
    expect(failureOf(() => services.listMemoryConflicts({ projectId: "project-2" }))).toEqual({
      message: "Caller is not authorized for project project-2.",
      tag: "UnauthorizedError",
    });
    expect(
      failureOf(() => services.suggestSkillFromMemories({ objective: "Review releases", projectId: "project-2" })),
    ).toEqual({ message: "Caller is not authorized for project project-2.", tag: "UnauthorizedError" });
    expect(repositories.skills.listSkills({ ownerTeamId: "team-1", status: "draft" })).toEqual([]);
  });

  it("retrieve_memory leaves out draft, rejected, and deprecated memories whose chunks are still indexed", async () => {
    for (const status of ["approved", "draft", "rejected", "deprecated"] as const) {
      const id = `memory-indexed-${status}`;
      repositories.memories.createMemory({
        body: "Release checklist: tag the commit, build, publish.",
        createdAt: TIMESTAMP,
        createdBy: "another-agent",
        id,
        projectId: "project-1",
        status,
        summary: "Release checklist.",
        teamId: "team-1",
        title: `Release checklist (${status})`,
        type: "procedure",
        updatedAt: TIMESTAMP,
        visibility: "team",
      });
      // A stale index: every chunk still says its memory is approved.
      repositories.memoryChunks.createMemoryChunks([
        {
          chunkIndex: 0,
          chunkText: "Release checklist: tag the commit, build, publish.",
          createdAt: TIMESTAMP,
          id: `${id}:chunk:0`,
          memoryId: id,
          memoryStatus: "approved",
          memoryType: "procedure",
          projectId: "project-1",
          teamId: "team-1",
          updatedAt: TIMESTAMP,
        },
      ]);
    }

    const packet = await services.retrieveMemory({
      projectIds: ["project-1"],
      query: "release checklist",
      teamId: "team-1",
    });

    expect(packet.memories.map((memory) => memory.memoryId)).toEqual(["memory-indexed-approved"]);
    expect(packet.omitted).toMatchObject({ stale: 1, unauthorized: 2 });
  });

  it("leaves out a superseded memory when the memory superseding it is older than MEMORY_SCAN_LIMIT others", async () => {
    // Newer team-1 memories, in a project the caller cannot see, outnumber the scan limit, so a scan
    // of the newest team memories no longer reaches memory-replacement.
    for (let index = 0; index < MEMORY_SCAN_LIMIT; index++) {
      repositories.memories.createMemory({
        body: "Unrelated note.",
        createdAt: NOW,
        createdBy: "another-agent",
        id: `memory-newer-${index}`,
        projectId: "project-2",
        status: "approved",
        summary: "Unrelated note.",
        teamId: "team-1",
        title: `Unrelated note ${index}`,
        type: "project_fact",
        updatedAt: NOW,
        visibility: "team",
      });
    }
    repositories.memoryChunks.createMemoryChunks([
      {
        chunkIndex: 0,
        chunkText: "Release freeze starts on Thursday.",
        createdAt: TIMESTAMP,
        id: "memory-superseded:chunk:0",
        memoryId: "memory-superseded",
        memoryStatus: "approved",
        memoryType: "decision",
        projectId: "project-1",
        teamId: "team-1",
        updatedAt: TIMESTAMP,
      },
    ]);

    const resource = services.getProjectMemoriesResource({ projectId: "project-1", teamId: "team-1" });
    const packet = await services.retrieveMemory({
      projectIds: ["project-1"],
      query: "release freeze",
      teamId: "team-1",
    });

    expect(resource.memories.map((memory) => memory.id)).not.toContain("memory-superseded");
    expect(failureOf(() => services.getMemory({ memoryId: "memory-superseded" }))).toEqual({
      message: "Memory memory-superseded has been superseded by newer memory.",
      tag: "InvalidStateError",
    });
    expect(packet.memories.map((memory) => memory.memoryId)).not.toContain("memory-superseded");
  });

  it("retrieve_memory rejects another team before writing a trace", async () => {
    await expect(services.retrieveMemory({ query: "release checklist", teamId: "team-2" })).rejects.toMatchObject({
      _tag: "UnauthorizedError",
      message: "Caller is not authorized for team team-2.",
    });
    expect(repositories.retrievalTraces.listRetrievalTraces({ teamId: "team-2" })).toEqual([]);
  });

  it.each([{ teamId: undefined }, { teamId: "" }])(
    "every tool and resource refuses a caller without a team (teamId: $teamId)",
    async ({ teamId }) => {
      const teamless = servicesOver(repositories, { projectIds: [], teamId, userId: "agent-1" });
      const candidate = { sourceArtifactId: "artifact-visible", teamId: "team-1", visibility: "team" } as const;

      expect(failureOf(() => teamless.createMemoryCandidate(candidate))).toEqual(refusal("create_memory_candidate"));
      expect(failureOf(() => teamless.getMemory({ memoryId: "memory-visible" }))).toEqual(refusal("get_memory"));
      expect(failureOf(() => teamless.getMemoryArtifact({ artifactId: "artifact-visible" }))).toEqual(
        refusal("get_memory_artifact"),
      );
      expect(
        failureOf(() => teamless.getProjectMemoriesResource({ projectId: "project-1", teamId: "team-1" })),
      ).toEqual(refusal("project_memories"));
      expect(failureOf(() => teamless.getSkillResource({ skillId: "skill-visible" }))).toEqual(refusal("skill"));
      expect(failureOf(() => teamless.getSkillPrompt({ skillId: "skill-visible" }))).toEqual(
        refusal("get_skill_prompt"),
      );
      expect(failureOf(() => teamless.listMemoryConflicts({ projectId: "project-1" }))).toEqual(
        refusal("list_memory_conflicts"),
      );
      expect(
        failureOf(() => teamless.suggestSkillFromMemories({ objective: "Review releases", projectId: "project-1" })),
      ).toEqual(refusal("suggest_skill_from_memories"));
      await expect(teamless.retrieveMemory({ query: "release checklist", teamId: "team-1" })).rejects.toMatchObject({
        _tag: "ValidationError",
        message: refusal("retrieve_memory").message,
      });

      expect(repositories.memories.listMemories({ status: "draft", teamId: "team-1" })).toEqual([]);
      expect(repositories.retrievalTraces.listRetrievalTraces({ teamId: "team-1" })).toEqual([]);
    },
  );
});

function createRepositories(sqlite: SQLiteConnection) {
  return {
    memoryArtifacts: createMemoryArtifactRepository(sqlite),
    memoryChunks: createMemoryChunkRepository(sqlite),
    memoryConflicts: createMemoryConflictRepository(sqlite),
    memories: createMemoryRepository(sqlite),
    retrievalTraces: createRetrievalTraceRepository(sqlite),
    skills: createSkillRepository(sqlite),
  };
}

function servicesOver(
  serviceRepositories: Parameters<typeof createMemoraMcpServices>[0]["repositories"],
  caller: CallerIdentity = CALLER,
) {
  return createMemoraMcpServices({
    getCaller: () => caller,
    logRetrievalTrace: () => {},
    now: () => new Date(NOW),
    repositories: serviceRepositories,
  });
}

// The failure of a call by a caller without a team.
function refusal(scopeName: string): { message: string; tag: string } {
  return {
    message: `${scopeName} requires caller team scope. Set MEMORA_MCP_TEAM_ID or provide an authenticated caller.`,
    tag: "ValidationError",
  };
}

// What a facade call threw: its tag and message.
function failureOf(call: () => void): { message: string; tag: string | undefined } {
  try {
    call();
  } catch (error) {
    return {
      message: Predicate.isError(error) ? error.message : String(error),
      tag: Predicate.hasProperty(error, "_tag") && Predicate.isString(error._tag) ? error._tag : undefined,
    };
  }

  throw new Error("Expected the call to fail.");
}

function seedRecords(seed: ReturnType<typeof createRepositories>): void {
  const memory = (id: string, overrides: Partial<CreateMemoryInput> = {}) =>
    seed.memories.createMemory({
      body: `${id} body.`,
      createdAt: TIMESTAMP,
      createdBy: "another-agent",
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
  memory("memory-private", { visibility: "private" });
  memory("memory-expired", { expiresAt: "2026-05-21T00:00:00.000Z" });
  memory("memory-superseded");
  memory("memory-replacement", { supersedesMemoryId: "memory-superseded" });
  memory("memory-other-project", { projectId: "project-2" });
  memory("memory-visible-prompt", { title: "release-review", type: "prompt_pattern" });
  memory("memory-private-prompt", { title: "private-review", type: "prompt_pattern", visibility: "private" });
  memory("memory-other-project-prompt", { projectId: "project-2", title: "other-review", type: "prompt_pattern" });

  const artifact = (
    id: string,
    overrides: { projectId?: string; suggestedVisibility?: "private"; teamId?: string } = {},
  ) =>
    seed.memoryArtifacts.createMemoryArtifact({
      createdAt: TIMESTAMP,
      createdBy: "another-agent",
      id,
      projectId: "project-1",
      rawTextPath: `memora://artifacts/${id}/raw.txt`,
      sourceType: "llm_thread",
      suggestedVisibility: "team",
      teamId: "team-1",
      title: id,
      updatedAt: TIMESTAMP,
      ...overrides,
    });
  artifact("artifact-visible");
  artifact("artifact-private", { suggestedVisibility: "private" });
  artifact("artifact-other-project", { projectId: "project-2" });
  artifact("artifact-other-team", { teamId: "team-2" });

  const skill = (id: string, overrides: Partial<CreateSkillInput> = {}) =>
    seed.skills.createSkill({
      approvedAt: TIMESTAMP,
      approvedBy: "reviewer-1",
      createdAt: TIMESTAMP,
      createdBy: "another-agent",
      description: `${id} description.`,
      id,
      isLatestApproved: true,
      name: id,
      ownerTeamId: "team-1",
      projectId: "project-1",
      promptTemplate: `${id} prompt.`,
      requiredTools: [],
      sourceMemoryIds: ["memory-visible"],
      status: "approved",
      updatedAt: TIMESTAMP,
      version: "1.0.0",
      ...overrides,
    });
  skill("skill-visible");
  skill("skill-other-project", { projectId: "project-2" });
  skill("skill-other-team", { ownerTeamId: "team-2" });
}
