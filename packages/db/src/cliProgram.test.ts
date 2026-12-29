import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "@effect/vitest";
import { Array as Arr, ConfigProvider, Effect, Logger, Predicate } from "effect";
import type { Layer } from "effect";
import { parseCliArguments, resolveMigrationDatabasePath, runDbCli } from "./cliProgram.js";
import { DEFAULT_DATABASE_PATH, loadMigrations } from "./migrations.js";

const migrationIds = Effect.promise(() => loadMigrations()).pipe(
  Effect.map((migrations) => migrations.map((migration) => migration.id)),
);

function environment(env: Record<string, string>): Layer.Layer<never> {
  return ConfigProvider.layer(ConfigProvider.fromEnv({ env }));
}

function capturingLogs(lines: Array<string>): Layer.Layer<never> {
  return Logger.layer([
    Logger.make(({ message }) => {
      lines.push(Arr.ensure(message).filter(Predicate.isString).join(" "));
    }),
  ]);
}

describe("parseCliArguments", () => {
  it("defaults to migrate without a database path", () => {
    expect(parseCliArguments([])).toEqual({ command: "migrate", dryRun: false });
  });

  it("reads the command, --dry-run, and the database flags", () => {
    expect(parseCliArguments(["validate"])).toEqual({ command: "validate", dryRun: false });
    expect(parseCliArguments(["migrate", "--dry-run", "--db", "a.sqlite"])).toEqual({
      command: "migrate",
      databasePath: "a.sqlite",
      dryRun: true,
    });
    expect(parseCliArguments(["--database", "a.sqlite", "--database=b.sqlite"])).toEqual({
      command: "migrate",
      databasePath: "b.sqlite",
      dryRun: false,
    });
    expect(parseCliArguments(["migrate", "--database"])).toEqual({ command: "migrate", dryRun: false });
  });
});

describe("resolveMigrationDatabasePath", () => {
  it.effect("prefers the --database flag over MEMORA_DB_DATABASE_PATH", () =>
    Effect.gen(function* () {
      const databasePath = yield* resolveMigrationDatabasePath("flag.sqlite").pipe(
        Effect.provide(environment({ MEMORA_DB_DATABASE_PATH: "environment.sqlite" })),
      );

      expect(databasePath).toBe("flag.sqlite");
    }),
  );

  it.effect("falls back to MEMORA_DB_DATABASE_PATH", () =>
    Effect.gen(function* () {
      const databasePath = yield* resolveMigrationDatabasePath(undefined).pipe(
        Effect.provide(environment({ MEMORA_DB_DATABASE_PATH: "environment.sqlite" })),
      );

      expect(databasePath).toBe("environment.sqlite");
    }),
  );

  it.effect("fails when neither is set, counting an empty MEMORA_DB_DATABASE_PATH as unset", () =>
    Effect.gen(function* () {
      const environments: Array<Record<string, string>> = [{}, { MEMORA_DB_DATABASE_PATH: "" }];

      for (const env of environments) {
        const error = yield* resolveMigrationDatabasePath(undefined).pipe(
          Effect.provide(environment(env)),
          Effect.flip,
        );

        expect(error).toMatchObject({ _tag: "ValidationError", message: "MEMORA_DB_DATABASE_PATH is not set" });
      }
    }),
  );
});

describe("runDbCli", () => {
  it.effect("validates every migration without a database path", () =>
    Effect.gen(function* () {
      const ids = yield* migrationIds;
      const lines: Array<string> = [];

      yield* runDbCli(["validate"]).pipe(Effect.provide([capturingLogs(lines), environment({})]));

      expect(lines).toEqual([
        ...ids.map((migrationId) => `Applied ${migrationId}`),
        `Validated ${ids.length} migration(s) against an in-memory database.`,
      ]);
    }),
  );

  it.effect("migrates and dry-runs the database named by MEMORA_DB_DATABASE_PATH", () =>
    Effect.gen(function* () {
      const directory = yield* Effect.acquireRelease(
        Effect.promise(() => mkdtemp(join(tmpdir(), "memora-db-cli-"))),
        (path) => Effect.promise(() => rm(path, { force: true, recursive: true })),
      );
      const databasePath = join(directory, "memora.sqlite");
      const ids = yield* migrationIds;
      const migrateLines: Array<string> = [];
      const dryRunLines: Array<string> = [];
      const env = environment({ MEMORA_DB_DATABASE_PATH: databasePath });

      yield* runDbCli(["migrate"]).pipe(Effect.provide([capturingLogs(migrateLines), env]));
      yield* runDbCli(["migrate", "--dry-run"]).pipe(Effect.provide([capturingLogs(dryRunLines), env]));

      expect(migrateLines.at(-1)).toBe(
        `Migration run complete for ${databasePath}. Applied ${ids.length} migration(s).`,
      );
      expect(dryRunLines).toEqual([
        `Dry run against ${databasePath}`,
        "No pending migrations.",
        `Dry run complete for ${databasePath}. Default database path is ${DEFAULT_DATABASE_PATH}.`,
      ]);
    }),
  );

  it.effect("fails migrate without a database path", () =>
    Effect.gen(function* () {
      const error = yield* runDbCli(["migrate"]).pipe(Effect.provide(environment({})), Effect.flip);

      expect(error).toMatchObject({ _tag: "ValidationError", message: "MEMORA_DB_DATABASE_PATH is not set" });
    }),
  );
});
