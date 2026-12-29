import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "@effect/vitest";
import { applyMigrationsEffect, createDatabaseRepositories, openSQLiteConnection } from "@memora/db";
import type { GraphqlCallerIdentity } from "@memora/schemas/graphql";
import { Effect } from "effect";
import { createMemoraGraphqlServer, listenMemoraGraphqlServer, makeMemoraGraphqlServer } from "./server.js";

const CALLER: GraphqlCallerIdentity = { projectIds: [], teamId: "team-1", userId: "user-1" };
const CLOSED_DATABASE_FAILURE = "MemoryRepository.getMemoryById failed: The database connection is not open";

// A database file in a temporary directory that is removed when the test's scope closes.
function temporaryDatabasePath(options: { readonly migrated: boolean }) {
  return Effect.acquireRelease(
    Effect.promise(() => mkdtemp(join(tmpdir(), "memora-api-scope-"))),
    (directory) => Effect.promise(() => rm(directory, { force: true, recursive: true })),
  ).pipe(
    Effect.map((directory) => join(directory, "memora.sqlite")),
    Effect.tap((databasePath) => (options.migrated ? applyMigrationsEffect({ databasePath }) : Effect.void)),
  );
}

describe("makeMemoraGraphqlServer", () => {
  it.effect("stops the HTTP server and closes the database when its scope closes", () =>
    Effect.gen(function* () {
      const databasePath = yield* temporaryDatabasePath({ migrated: true });
      const server = yield* Effect.scoped(
        Effect.gen(function* () {
          const server = yield* makeMemoraGraphqlServer({ databasePath, getCaller: () => CALLER });
          yield* listenMemoraGraphqlServer(server, { host: "127.0.0.1", port: 0 });

          expect(server.server.listening).toBe(true);
          expect(yield* server.services.memory("memory-1", CALLER)).toBeNull();

          return server;
        }),
      );

      expect(server.server.listening).toBe(false);
      const failure = yield* Effect.flip(server.services.memory("memory-1", CALLER));
      expect(failure.message).toBe(CLOSED_DATABASE_FAILURE);
    }),
  );

  it.effect("fails with UnmigratedDatabaseError for a database without tables", () =>
    Effect.gen(function* () {
      const databasePath = yield* temporaryDatabasePath({ migrated: false });
      const failure = yield* Effect.flip(Effect.scoped(makeMemoraGraphqlServer({ databasePath })));

      expect(failure).toMatchObject({ _tag: "UnmigratedDatabaseError", databasePath });
      expect(failure.message).toContain(
        `Unable to start Memora GraphQL API because the SQLite database at ${databasePath} is not migrated. Run "pnpm db:migrate" from the repository root, or point MEMORA_API_DATABASE_PATH/MEMORA_DATABASE_PATH to an existing migrated database. Original error: no such table:`,
      );
    }),
  );
});

describe("createMemoraGraphqlServer", () => {
  it.effect("closes the database it opened", () =>
    Effect.gen(function* () {
      const databasePath = yield* temporaryDatabasePath({ migrated: true });
      const server = yield* Effect.promise(() => createMemoraGraphqlServer({ databasePath }));

      yield* Effect.promise(() => server.close());

      const failure = yield* Effect.flip(server.services.memory("memory-1", CALLER));
      expect(failure.message).toBe(CLOSED_DATABASE_FAILURE);
    }),
  );

  it.effect("fails operations made after close with a clear InternalError", () =>
    Effect.gen(function* () {
      const databasePath = yield* temporaryDatabasePath({ migrated: true });
      const server = yield* Effect.promise(() => createMemoraGraphqlServer({ databasePath }));
      const query = `{ memory(id: "memory-1") { id } }`;

      expect(yield* Effect.promise(() => server.executeOperation({ caller: CALLER, query }))).toEqual({
        data: { memory: null },
      });
      yield* Effect.promise(() => server.close());

      const result = yield* Effect.promise(() => server.executeOperation({ caller: CALLER, query }));
      expect(result.errors?.map((error) => [error.extensions.code, error.message])).toEqual([
        ["InternalError", "The GraphQL server is closed."],
      ]);
    }),
  );

  it.effect("leaves injected repositories open", () =>
    Effect.gen(function* () {
      const databasePath = yield* temporaryDatabasePath({ migrated: true });
      const connection = yield* Effect.acquireRelease(
        Effect.promise(() => openSQLiteConnection({ databasePath })),
        (connection) => Effect.sync(() => connection.close()),
      );
      const repositories = createDatabaseRepositories(connection);
      const server = yield* Effect.promise(() => createMemoraGraphqlServer({ repositories }));

      yield* Effect.promise(() => server.close());

      expect(repositories.memories.getMemoryById("memory-1")).toBeNull();
    }),
  );
});
