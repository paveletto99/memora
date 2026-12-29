import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, expectTypeOf, it } from "@effect/vitest";
import { Effect, Layer, Tracer } from "effect";
import { DatabaseConnection } from "../databaseConnection.js";
import type { PersistenceError } from "../errors.js";
import { applyMigrations } from "../migrations.js";
import type { CreateMemoryChunkInput, CreateMemoryInput, PersistedMemory } from "../types.js";
import { Repositories, toEffectRepositories } from "./effectRepositories.js";
import type { EffectRepositories, EffectRepository, RepositoriesShape } from "./effectRepositories.js";
import { createDatabaseRepositories } from "./index.js";
import type { DatabaseRepositories, MemoryChunkVectorRepository, MemoryRepository } from "./index.js";

const TIMESTAMP = "2026-05-28T10:00:00.000Z";

const MEMORY: CreateMemoryInput = {
  body: "Use hybrid retrieval for agent context.",
  createdAt: TIMESTAMP,
  createdBy: "user-1",
  id: "memory-1",
  projectId: "project-1",
  status: "approved",
  summary: "Hybrid retrieval decision.",
  teamId: "team-1",
  title: "Hybrid retrieval",
  type: "decision",
  updatedAt: TIMESTAMP,
  visibility: "team",
};

// Migrates a database file in a temporary directory that is removed when the test's scope closes.
const migratedDatabasePath = Effect.gen(function* () {
  const directory = yield* Effect.acquireRelease(
    Effect.promise(() => mkdtemp(join(tmpdir(), "memora-db-repositories-"))),
    (path) => Effect.promise(() => rm(path, { force: true, recursive: true })),
  );
  const databasePath = join(directory, "memora.sqlite");
  yield* Effect.promise(() => applyMigrations({ databasePath }));

  return databasePath;
});

function repositoriesOver(databasePath: string): Layer.Layer<Repositories, PersistenceError> {
  return Repositories.layer.pipe(Layer.provide(DatabaseConnection.layer({ databasePath })));
}

function recordSpanNames(spanNames: Array<string>): Tracer.Tracer {
  return Tracer.make({
    span(options) {
      spanNames.push(options.name);
      return new Tracer.NativeSpan(options);
    },
  });
}

function chunk(id: string, chunkIndex: number): CreateMemoryChunkInput {
  return {
    chunkIndex,
    chunkText: `Chunk ${chunkIndex} of the hybrid retrieval decision.`,
    createdAt: TIMESTAMP,
    id,
    memoryId: MEMORY.id,
    memoryStatus: "approved",
    memoryType: "decision",
    teamId: MEMORY.teamId,
    updatedAt: TIMESTAMP,
  };
}

function methodNamesByRepository(repositories: DatabaseRepositories | RepositoriesShape) {
  return Object.fromEntries(
    Object.entries(repositories).map(([name, repository]) => [name, Object.keys(repository).sort()]),
  );
}

describe("Repositories", () => {
  it.effect("runs the repository methods as Effects over a migrated database", () =>
    Effect.gen(function* () {
      const databasePath = yield* migratedDatabasePath;

      yield* Effect.gen(function* () {
        const repositories = yield* Repositories;

        // createMemoryCandidate delegates to this.createMemory, so it also proves the method receiver.
        const candidate = yield* repositories.memories.createMemoryCandidate({ ...MEMORY, status: undefined });
        const conflict = yield* repositories.memoryConflicts.createMemoryConflict({
          conflictType: "stale_memory",
          detectedAt: TIMESTAMP,
          explanation: "memory-1 has not been reviewed since the retrieval rewrite.",
          id: "conflict-1",
          memoryAId: MEMORY.id,
          memoryBId: MEMORY.id,
          severity: "low",
          status: "open",
          teamId: MEMORY.teamId,
        });

        expect(candidate).toMatchObject({ id: MEMORY.id, status: "draft" });
        expect(yield* repositories.memories.getMemoryById(MEMORY.id)).toEqual(candidate);
        expect(yield* repositories.memories.listMemories({ teamId: MEMORY.teamId })).toEqual([candidate]);
        expect(yield* repositories.memoryConflicts.listMemoryConflicts({ memoryId: MEMORY.id })).toEqual([conflict]);
        expect(yield* repositories.memories.getMemoryById("memory-missing")).toBeNull();
      }).pipe(Effect.provide(repositoriesOver(databasePath)));
    }),
  );

  it.effect("exposes every method of every synchronous repository", () =>
    Effect.gen(function* () {
      const databasePath = yield* migratedDatabasePath;

      yield* Effect.gen(function* () {
        const repositories = yield* Repositories;
        const connection = yield* DatabaseConnection;

        expect(methodNamesByRepository(repositories)).toEqual(
          methodNamesByRepository(createDatabaseRepositories(connection)),
        );
      }).pipe(Effect.provide(Layer.provideMerge(Repositories.layer, DatabaseConnection.layer({ databasePath }))));
    }),
  );

  it.effect("fails with a PersistenceError named after the repository method", () =>
    Effect.gen(function* () {
      const databasePath = yield* migratedDatabasePath;

      yield* Effect.gen(function* () {
        const { memories } = yield* Repositories;

        const invalidInput = yield* Effect.flip(memories.getMemoryById(" "));
        yield* memories.createMemory(MEMORY);
        const duplicate = yield* Effect.flip(memories.createMemory(MEMORY));

        expect(invalidInput._tag).toBe("PersistenceError");
        expect(invalidInput.operation).toBe("MemoryRepository.getMemoryById");
        expect(invalidInput.message).toBe("MemoryRepository.getMemoryById failed: id must be a non-empty string.");
        expect(duplicate.operation).toBe("MemoryRepository.createMemory");
        expect(duplicate.message).toContain("UNIQUE constraint failed: memories.id");
      }).pipe(Effect.provide(repositoriesOver(databasePath)));
    }),
  );

  it.effect("fails instead of returning a persisted value the domain does not define", () =>
    Effect.gen(function* () {
      const databasePath = yield* migratedDatabasePath;

      yield* Effect.gen(function* () {
        const { memories } = yield* Repositories;
        const connection = yield* DatabaseConnection;

        yield* memories.createMemory(MEMORY);
        connection.prepare("UPDATE memories SET visibility = ? WHERE id = ?;").run("public", MEMORY.id);
        const error = yield* Effect.flip(memories.getMemoryById(MEMORY.id));

        expect(error.operation).toBe("MemoryRepository.getMemoryById");
        expect(error.message).toBe(
          'MemoryRepository.getMemoryById failed: Unknown persisted value "public" in memories.visibility for id memory-1.',
        );
      }).pipe(Effect.provide(Layer.provideMerge(Repositories.layer, DatabaseConnection.layer({ databasePath }))));
    }),
  );

  it.effect("keeps a repository transaction atomic", () =>
    Effect.gen(function* () {
      const databasePath = yield* migratedDatabasePath;

      yield* Effect.gen(function* () {
        const { memories, memoryChunks } = yield* Repositories;

        yield* memories.createMemory(MEMORY);
        const error = yield* Effect.flip(
          memoryChunks.createMemoryChunks([chunk("chunk-1", 0), { ...chunk("chunk-2", 1), chunkIndex: -1 }]),
        );

        expect(error.message).toBe(
          "MemoryChunkRepository.createMemoryChunks failed: chunkIndex must be a non-negative integer.",
        );
        expect(yield* memoryChunks.listMemoryChunksByMemoryId({ memoryId: MEMORY.id })).toEqual([]);
      }).pipe(Effect.provide(repositoriesOver(databasePath)));
    }),
  );

  it.effect("runs each method call in a span named after the method", () =>
    Effect.gen(function* () {
      const databasePath = yield* migratedDatabasePath;
      const spanNames: Array<string> = [];

      yield* Effect.gen(function* () {
        const { memories } = yield* Repositories;
        yield* memories.listMemories({ teamId: MEMORY.teamId });
        yield* Effect.flip(memories.getMemoryById(" "));
      }).pipe(Effect.provide(repositoriesOver(databasePath)), Effect.withTracer(recordSpanNames(spanNames)));

      expect(spanNames).toEqual(["MemoryRepository.listMemories", "MemoryRepository.getMemoryById"]);
    }),
  );

  it.effect("fails to build over a database that is not migrated", () =>
    Effect.gen(function* () {
      const error = yield* Repositories.pipe(Effect.provide(repositoriesOver(":memory:")), Effect.flip);

      expect(error.operation).toBe("createDatabaseRepositories");
      expect(error.message).toContain("no such table");
    }),
  );

  it("maps each synchronous signature to an Effect that fails with PersistenceError", () => {
    type Service = Repositories["Service"];

    expectTypeOf<Service["memories"]["getMemoryById"]>().toEqualTypeOf<
      (id: string) => Effect.Effect<PersistedMemory | null, PersistenceError>
    >();
    expectTypeOf<Service["memoryChunkVectors"]["deleteMemoryChunkVectorsByChunkIds"]>().toEqualTypeOf<
      (chunkIds: ReadonlyArray<string>) => Effect.Effect<void, PersistenceError>
    >();
  });
});

describe("toEffectRepositories", () => {
  it.effect("wraps the repositories it is given and leaves out the rest", () =>
    Effect.gen(function* () {
      const databasePath = yield* migratedDatabasePath;

      yield* Effect.gen(function* () {
        const { memories } = createDatabaseRepositories(yield* DatabaseConnection);
        const wrapped = toEffectRepositories({ memories, now: () => new Date(TIMESTAMP), skills: undefined });

        const created = yield* wrapped.memories.createMemoryCandidate({ ...MEMORY, status: undefined });

        expect(Object.keys(wrapped)).toEqual(["memories"]);
        expect(yield* wrapped.memories.getMemoryById(MEMORY.id)).toEqual(created);
      }).pipe(Effect.provide(DatabaseConnection.layer({ databasePath })));
    }),
  );

  it.effect("fails a test double's throw with a PersistenceError in a span named after the method", () =>
    Effect.gen(function* () {
      const databasePath = yield* migratedDatabasePath;
      const spanNames: Array<string> = [];
      const failure = new Error("database is locked");

      yield* Effect.gen(function* () {
        const { memories } = createDatabaseRepositories(yield* DatabaseConnection);
        const failingMemories: MemoryRepository = {
          ...memories,
          getMemoryById() {
            throw failure;
          },
        };
        const wrapped = toEffectRepositories({ memories: failingMemories });

        const error = yield* Effect.flip(wrapped.memories.getMemoryById(MEMORY.id));

        expect(error).toMatchObject({ _tag: "PersistenceError", operation: "MemoryRepository.getMemoryById" });
        expect(error.cause).toBe(failure);
      }).pipe(
        Effect.provide(DatabaseConnection.layer({ databasePath })),
        Effect.withTracer(recordSpanNames(spanNames)),
      );

      expect(spanNames).toEqual(["MemoryRepository.getMemoryById"]);
    }),
  );

  it("keeps optional repositories optional and drops keys that are not repositories", () => {
    type Wrapped = EffectRepositories<{
      memories: MemoryRepository;
      memoryChunkVectors?: MemoryChunkVectorRepository;
      now: () => Date;
    }>;

    expectTypeOf<Wrapped>().toEqualTypeOf<{
      readonly memories: EffectRepository<MemoryRepository>;
      readonly memoryChunkVectors?: EffectRepository<MemoryChunkVectorRepository>;
    }>();
  });
});
