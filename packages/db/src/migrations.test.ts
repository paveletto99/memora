import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "@effect/vitest";
import { Array as Arr, Effect, Logger, Predicate, Tracer } from "effect";
import type { Layer } from "effect";
import { DatabaseConnection } from "./databaseConnection.js";
import type { PersistenceError } from "./errors.js";
import {
  applyMigrations,
  applyMigrationsEffect,
  loadMigrations,
  MIGRATIONS_TABLE_NAME,
  validateMigrations,
  validateMigrationsEffect,
} from "./migrations.js";
import { openSQLiteConnection } from "./sqlite.js";
import type { SQLiteConnection } from "./sqlite.js";

const temporaryDirectory = Effect.acquireRelease(
  Effect.promise(() => mkdtemp(join(tmpdir(), "memora-migrations-"))),
  (directory) => Effect.promise(() => rm(directory, { force: true, recursive: true })),
);

const migrationIds = Effect.promise(() => loadMigrations()).pipe(
  Effect.map((migrations) => migrations.map((migration) => migration.id)),
);

function capturingLogs(lines: Array<string>): Layer.Layer<never> {
  return Logger.layer([
    Logger.make(({ message }) => {
      lines.push(Arr.ensure(message).filter(Predicate.isString).join(" "));
    }),
  ]);
}

function withDatabase<A>(
  databasePath: string,
  use: (connection: SQLiteConnection) => A,
): Effect.Effect<A, PersistenceError> {
  return DatabaseConnection.pipe(
    Effect.map(use),
    Effect.provide(DatabaseConnection.layer({ createDirectory: false, databasePath })),
  );
}

function readAppliedMigrationIds(databasePath: string): Effect.Effect<Array<string>, PersistenceError> {
  return withDatabase(databasePath, (connection) =>
    connection
      .prepare(`SELECT id FROM ${MIGRATIONS_TABLE_NAME} ORDER BY id ASC;`)
      .all<{ id: string }>()
      .map((row) => row.id),
  );
}

describe("applyMigrations", () => {
  it("applies the sqlite-vec schema by default", async () => {
    const tempDirectory = await mkdtemp(join(tmpdir(), "memora-migrations-"));
    const databasePath = join(tempDirectory, "memora.sqlite");

    try {
      await applyMigrations({ databasePath });

      const connection = await openSQLiteConnection({ databasePath });

      try {
        const vectorTable = connection
          .prepare("SELECT name FROM sqlite_master WHERE name = ? LIMIT 1;")
          .get<{ name: string }>("memory_chunk_vectors");
        const vectorMigration = connection
          .prepare(`SELECT id FROM ${MIGRATIONS_TABLE_NAME} WHERE id = ? LIMIT 1;`)
          .get<{ id: string }>("0002_memory_chunk_vectors");

        expect(vectorTable).toEqual({ name: "memory_chunk_vectors" });
        expect(vectorMigration).toEqual({ id: "0002_memory_chunk_vectors" });
      } finally {
        connection.close();
      }
    } finally {
      await rm(tempDirectory, { force: true, recursive: true });
    }
  });

  it("passes each progress line to the log callback", async () => {
    const tempDirectory = await mkdtemp(join(tmpdir(), "memora-migrations-"));
    const databasePath = join(tempDirectory, "memora.sqlite");
    const lines: Array<string> = [];
    const log = (line: string) => {
      lines.push(line);
    };

    try {
      const result = await applyMigrations({ databasePath, log });
      await applyMigrations({ databasePath, dryRun: true, log });

      expect(lines).toEqual([
        ...result.applied.map((migrationId) => `Applied ${migrationId}`),
        `Dry run against ${databasePath}`,
        "No pending migrations.",
      ]);
    } finally {
      await rm(tempDirectory, { force: true, recursive: true });
    }
  });

  it("rejects with a MigrationError when the database cannot be opened", async () => {
    const tempDirectory = await mkdtemp(join(tmpdir(), "memora-migrations-"));

    try {
      await expect(applyMigrations({ databasePath: tempDirectory })).rejects.toMatchObject({
        _tag: "MigrationError",
        databasePath: tempDirectory,
      });
    } finally {
      await rm(tempDirectory, { force: true, recursive: true });
    }
  });
});

describe("validateMigrations", () => {
  it("applies every migration to an in-memory database", async () => {
    const lines: Array<string> = [];

    const result = await validateMigrations({
      log: (line) => {
        lines.push(line);
      },
    });

    expect(result.validated).toEqual((await loadMigrations()).map((migration) => migration.id));
    expect(lines).toEqual(result.validated.map((migrationId) => `Applied ${migrationId}`));
  });
});

// The SHA-256 of each committed migration. A database records the migrations it ran and never runs one
// again, so an edited migration leaves those databases on the old schema: change the schema in a new
// migration instead. Record each new migration here when you add it.
const COMMITTED_MIGRATION_SHA256: Record<string, string> = {
  "0001_initial_schema": "6b5a317d1bbd038d33f5d3be122a784b4b3ddf5f93a00ba78f8f83ad1791990b",
  "0002_memory_chunk_vectors": "7bdbe1d521959c7c558bc71ba44f9821ee6c4dd538953c5830396703f608ff69",
  "0003_memory_artifacts": "abfd53dd6b9af59448acda8806b3e5f6d9945744de0c9b0e0f619147b8f109c3",
  "0004_foundation_records": "b83b1e0a06af5587cf1b1f145d8bdc823a720826f3940acf7f355d520dd1569c",
  "0005_retrieval_trace_metadata": "da72178523b0b0f1ca22b67991e65b36725f0c4bf49b93249418fa93d81d1ec3",
  "0006_skill_versioning": "0607a03cb83a0cc076d7b6829b266bb1c941689940d0deb48264b58a13d89695",
};

describe("committed migrations", () => {
  it("are never edited or removed, and each new one is recorded", async () => {
    const migrations = await loadMigrations();

    expect(
      Object.fromEntries(
        migrations.map((migration) => [migration.id, createHash("sha256").update(migration.sql).digest("hex")]),
      ),
    ).toEqual(COMMITTED_MIGRATION_SHA256);
  });
});

describe("applyMigrationsEffect", () => {
  it.effect("applies every pending migration once and logs each one", () =>
    Effect.gen(function* () {
      const databasePath = join(yield* temporaryDirectory, "memora.sqlite");
      const ids = yield* migrationIds;
      const lines: Array<string> = [];

      const first = yield* applyMigrationsEffect({ databasePath }).pipe(Effect.provide(capturingLogs(lines)));
      const second = yield* applyMigrationsEffect({ databasePath }).pipe(Effect.provide(capturingLogs(lines)));

      expect(first).toEqual({ applied: ids, databasePath, pending: [] });
      expect(second).toEqual({ applied: [], databasePath, pending: [] });
      expect(lines).toEqual([
        ...ids.map((migrationId) => `Applied ${migrationId}`),
        `No pending migrations for ${databasePath}.`,
      ]);
      expect(yield* readAppliedMigrationIds(databasePath)).toEqual(ids);
    }),
  );

  it.effect("reports pending migrations on a dry run without creating the database", () =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectory;
      const databasePath = join(directory, "data", "memora.sqlite");
      const ids = yield* migrationIds;
      const lines: Array<string> = [];

      const result = yield* applyMigrationsEffect({ databasePath, dryRun: true }).pipe(
        Effect.provide(capturingLogs(lines)),
      );

      expect(result).toEqual({ applied: [], databasePath, pending: ids });
      expect(lines).toEqual([`Dry run against ${databasePath}`, ...ids.map((migrationId) => `Pending ${migrationId}`)]);
      expect(existsSync(join(directory, "data"))).toBe(false);
    }),
  );

  it.effect("applies nothing and names the migration when one fails", () =>
    Effect.gen(function* () {
      const databasePath = join(yield* temporaryDirectory, "memora.sqlite");
      const lines: Array<string> = [];
      // 0003_memory_artifacts indexes team_id, which this pre-existing table does not have.
      yield* withDatabase(databasePath, (connection) =>
        connection.exec("CREATE TABLE memory_artifacts (id TEXT PRIMARY KEY);"),
      );

      const error = yield* applyMigrationsEffect({ databasePath }).pipe(
        Effect.provide(capturingLogs(lines)),
        Effect.flip,
      );

      expect(error._tag).toBe("MigrationError");
      expect(error.databasePath).toBe(databasePath);
      expect(error.migrationId).toBe("0003_memory_artifacts");
      expect(error.message).toBe(`Migrating ${databasePath} failed at 0003_memory_artifacts: no such column: team_id`);
      expect(lines).toEqual([]);
      expect(yield* readAppliedMigrationIds(databasePath)).toEqual([]);
      expect(
        yield* withDatabase(databasePath, (connection) =>
          connection.prepare("SELECT name FROM sqlite_master WHERE name = ?;").get("memories"),
        ),
      ).toBeUndefined();
    }),
  );

  it.effect("fails with a MigrationError when the database cannot be opened", () =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectory;

      const error = yield* applyMigrationsEffect({ databasePath: directory }).pipe(Effect.flip);

      expect(error).toMatchObject({ _tag: "MigrationError", databasePath: directory });
      expect(error.migrationId).toBeUndefined();
      expect(error.message).toContain(`Migrating ${directory} failed: Unable to open SQLite database at ${directory}.`);
    }),
  );

  it.effect("validates every migration against an in-memory database in traced spans", () =>
    Effect.gen(function* () {
      const ids = yield* migrationIds;
      const lines: Array<string> = [];
      const spanNames: Array<string> = [];
      const recordingTracer = Tracer.make({
        span(options) {
          spanNames.push(options.name);
          return new Tracer.NativeSpan(options);
        },
      });

      const result = yield* validateMigrationsEffect().pipe(
        Effect.provide(capturingLogs(lines)),
        Effect.withTracer(recordingTracer),
      );

      expect(result).toEqual({ validated: ids });
      expect(lines).toEqual(ids.map((migrationId) => `Applied ${migrationId}`));
      expect(spanNames).toEqual(["Migrations.validate", "Migrations.apply"]);
    }),
  );
});
