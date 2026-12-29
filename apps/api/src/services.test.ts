import { describe, expect, it } from "@effect/vitest";
import type { MemoryStatus, SkillStatus } from "@memora/core/domain";
import { createDatabaseRepositories, loadMigrations, openSQLiteConnection } from "@memora/db";
import type { CreateMemoryInput, CreateSkillInput, DatabaseRepositories } from "@memora/db";
import { MemorySearch } from "@memora/retrieval";
import type { GraphqlCallerIdentity } from "@memora/schemas/graphql";
import { Effect, Layer } from "effect";
import { GraphqlRepositories } from "./repositories.js";
import { MemoraGraphqlServices } from "./services.js";

const CALLER: GraphqlCallerIdentity = { projectIds: [], teamId: "team-1", userId: "reviewer-1" };
const TIMESTAMP = "2026-01-01T00:00:00.000Z";

const MEMORY: CreateMemoryInput = {
  body: "Use hybrid retrieval for team memory.",
  createdAt: TIMESTAMP,
  createdBy: CALLER.userId,
  id: "memory-1",
  status: "draft",
  summary: "Hybrid retrieval decision.",
  teamId: "team-1",
  title: "Hybrid retrieval",
  type: "decision",
  updatedAt: TIMESTAMP,
  visibility: "team",
};

const SKILL: CreateSkillInput = {
  createdAt: TIMESTAMP,
  createdBy: CALLER.userId,
  description: "Review retrieval changes.",
  id: "skill-1",
  name: "retrieval-review",
  ownerTeamId: "team-1",
  promptTemplate: "Review retrieval scope and traces.",
  requiredTools: ["read_file"],
  sourceMemoryIds: [],
  status: "draft",
  updatedAt: TIMESTAMP,
  version: "0.1.0",
};

// Repositories over a migrated in-memory database, closed when the test's scope closes.
const inMemoryRepositories = Effect.acquireRelease(
  Effect.promise(async () => {
    const connection = await openSQLiteConnection({ databasePath: ":memory:" });
    for (const migration of await loadMigrations()) {
      connection.exec(migration.sql);
    }
    return connection;
  }),
  (connection) => Effect.sync(() => connection.close()),
).pipe(Effect.map(createDatabaseRepositories));

// Status transitions never search, so MemorySearch finds nothing.
function servicesOver(repositories: DatabaseRepositories) {
  const services = Effect.gen(function* () {
    return yield* MemoraGraphqlServices;
  });

  return services.pipe(
    Effect.provide(
      MemoraGraphqlServices.layer({ now: () => new Date(TIMESTAMP) }).pipe(
        Layer.provide(GraphqlRepositories.layerFromRepositories(repositories)),
        Layer.provide(Layer.succeed(MemorySearch, MemorySearch.of({ searchMemories: () => Effect.succeed([]) }))),
      ),
    ),
  );
}

function previousStatuses(repositories: DatabaseRepositories, targetId: string): Array<unknown> {
  return repositories.auditEvents
    .listAuditEvents({ targetId, teamId: "team-1" })
    .map((event) => [event.action, event.metadata?.previousStatus]);
}

describe("MemoraGraphqlServices status transitions", () => {
  const memoryCases: ReadonlyArray<{
    current: MemoryStatus;
    operation: "approveMemory" | "deprecateMemory" | "rejectMemory";
    message: string;
  }> = [
    {
      current: "approved",
      message: "Memory memory-1 must be draft before it can transition to approved.",
      operation: "approveMemory",
    },
    {
      current: "deprecated",
      message: "Memory memory-1 must be draft before it can transition to rejected.",
      operation: "rejectMemory",
    },
    {
      current: "draft",
      message: "Memory memory-1 must be approved before it can transition to deprecated.",
      operation: "deprecateMemory",
    },
  ];

  it.effect.each(memoryCases)("$operation fails with ConflictError when the memory is $current", (testCase) =>
    Effect.gen(function* () {
      const repositories = yield* inMemoryRepositories;
      repositories.memories.createMemory({ ...MEMORY, status: testCase.current });
      const services = yield* servicesOver(repositories);

      const error = yield* Effect.flip(services[testCase.operation]("memory-1", CALLER));

      expect(error).toMatchObject({ _tag: "ConflictError", message: testCase.message });
      expect(repositories.memories.getMemoryById("memory-1")?.status).toBe(testCase.current);
    }),
  );

  const skillCases: ReadonlyArray<{
    current: SkillStatus;
    operation: "approveSkill" | "deprecateSkill" | "rejectSkill";
    message: string;
  }> = [
    {
      current: "approved",
      message: "Skill skill-1 must be draft before it can transition to approved.",
      operation: "approveSkill",
    },
    {
      current: "rejected",
      message: "Skill skill-1 must be draft before it can transition to rejected.",
      operation: "rejectSkill",
    },
    {
      current: "draft",
      message: "Skill skill-1 must be approved before it can transition to deprecated.",
      operation: "deprecateSkill",
    },
  ];

  it.effect.each(skillCases)("$operation fails with ConflictError when the skill is $current", (testCase) =>
    Effect.gen(function* () {
      const repositories = yield* inMemoryRepositories;
      repositories.skills.createSkill({ ...SKILL, status: testCase.current });
      const services = yield* servicesOver(repositories);

      const error = yield* Effect.flip(services[testCase.operation]("skill-1", CALLER));

      expect(error).toMatchObject({ _tag: "ConflictError", message: testCase.message });
      expect(repositories.skills.getSkillById("skill-1")?.status).toBe(testCase.current);
    }),
  );

  it.effect("audits each memory transition with the status it left", () =>
    Effect.gen(function* () {
      const repositories = yield* inMemoryRepositories;
      repositories.memories.createMemory(MEMORY);
      const services = yield* servicesOver(repositories);

      yield* services.approveMemory("memory-1", CALLER, "Matches the ADR.");
      const deprecated = yield* services.deprecateMemory("memory-1", CALLER);

      expect(deprecated.status).toBe("deprecated");
      expect(previousStatuses(repositories, "memory-1")).toEqual(
        expect.arrayContaining([
          ["memory_candidate_approved", "draft"],
          ["memory_deprecated", "approved"],
        ]),
      );
    }),
  );

  it.effect("audits each skill transition with the status it left", () =>
    Effect.gen(function* () {
      const repositories = yield* inMemoryRepositories;
      repositories.skills.createSkill(SKILL);
      const services = yield* servicesOver(repositories);

      yield* services.approveSkill("skill-1", CALLER);
      const deprecated = yield* services.deprecateSkill("skill-1", CALLER, "Replaced by a newer review.");

      expect(deprecated.status).toBe("deprecated");
      expect(previousStatuses(repositories, "skill-1")).toEqual(
        expect.arrayContaining([
          ["skill_approved", "draft"],
          ["skill_deprecated", "approved"],
        ]),
      );
    }),
  );
});
