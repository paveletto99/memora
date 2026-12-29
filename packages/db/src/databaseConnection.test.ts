import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { DatabaseConnection } from "./databaseConnection.js";
import { openSQLiteConnection } from "./sqlite.js";

const temporaryDirectory = Effect.acquireRelease(
  Effect.promise(() => mkdtemp(join(tmpdir(), "memora-db-connection-"))),
  (directory) => Effect.promise(() => rm(directory, { force: true, recursive: true })),
);

describe("DatabaseConnection", () => {
  it.effect("opens the database and closes it when the layer is released", () =>
    Effect.gen(function* () {
      const connection = yield* Effect.gen(function* () {
        const openConnection = yield* DatabaseConnection;
        expect(openConnection.prepare("SELECT 1 AS value;").get()).toEqual({ value: 1 });
        return openConnection;
      }).pipe(Effect.provide(DatabaseConnection.layer({ databasePath: ":memory:" })));

      expect(() => connection.prepare("SELECT 1 AS value;")).toThrow("The database connection is not open");
    }),
  );

  it.effect("leaves a connection it did not open open", () =>
    Effect.gen(function* () {
      const connection = yield* Effect.acquireRelease(
        Effect.promise(() => openSQLiteConnection({ databasePath: ":memory:" })),
        (openConnection) => Effect.sync(() => openConnection.close()),
      );

      const provided = yield* DatabaseConnection.pipe(
        Effect.provide(DatabaseConnection.layerFromConnection(connection)),
      );

      expect(provided).toBe(connection);
      expect(connection.prepare("SELECT 1 AS value;").get()).toEqual({ value: 1 });
    }),
  );

  it.effect("fails with a PersistenceError when the database cannot be opened", () =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectory;

      const error = yield* DatabaseConnection.pipe(
        Effect.provide(DatabaseConnection.layer({ databasePath: directory })),
        Effect.flip,
      );

      expect(error._tag).toBe("PersistenceError");
      expect(error.operation).toBe("openSQLiteConnection");
      expect(error.message).toContain(`openSQLiteConnection failed: Unable to open SQLite database at ${directory}.`);
    }),
  );
});
