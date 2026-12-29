import { access, readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Array as Arr, Effect, Logger, Predicate } from "effect";
import type { Layer } from "effect";
import { acquireSQLiteConnection } from "./databaseConnection.js";
import { MigrationError } from "./errors.js";
import { resolveDatabasePath } from "./sqlite.js";
import type { SQLiteConnection } from "./sqlite.js";

type AppliedMigrationRow = {
  id: string;
};

export type LoadedMigration = {
  fileName: string;
  filePath: string;
  id: string;
  sql: string;
};

export type ApplyMigrationsEffectOptions = {
  databasePath?: string;
  dryRun?: boolean;
};

export type ApplyMigrationsOptions = ApplyMigrationsEffectOptions & {
  log?: (line: string) => void;
};

export type ApplyMigrationsResult = {
  applied: Array<string>;
  databasePath: string;
  pending: Array<string>;
};

export type ValidateMigrationsOptions = {
  log?: (line: string) => void;
};

export type ValidationResult = {
  validated: Array<string>;
};

const PACKAGE_ROOT = resolve(import.meta.dirname, "..");
const MIGRATIONS_DIRECTORY = resolve(PACKAGE_ROOT, "migrations");

export const MIGRATIONS_TABLE_NAME = "__memora_migrations";
export { DEFAULT_DATABASE_PATH, resolveDatabasePath } from "./sqlite.js";

const CREATE_MIGRATIONS_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS ${MIGRATIONS_TABLE_NAME} (
    id TEXT PRIMARY KEY,
    file_name TEXT NOT NULL,
    applied_at TEXT NOT NULL
  );
`;

export async function loadMigrations(): Promise<Array<LoadedMigration>> {
  const fileNames = (await readdir(MIGRATIONS_DIRECTORY))
    .filter((fileName: string) => fileName.endsWith(".sql"))
    .sort((left: string, right: string) => left.localeCompare(right));

  return Promise.all(
    fileNames.map(async (fileName: string) => {
      const filePath = resolve(MIGRATIONS_DIRECTORY, fileName);
      const sql = await readFile(filePath, "utf8");

      return {
        fileName,
        filePath,
        id: fileName.replace(/\.sql$/, ""),
        sql,
      } satisfies LoadedMigration;
    }),
  );
}

/**
 * Applies the pending migrations to `databasePath` in one transaction, or with `dryRun` only reports
 * them, logging each step with Effect.logInfo.
 */
export const applyMigrationsEffect: (
  options?: ApplyMigrationsEffectOptions,
) => Effect.Effect<ApplyMigrationsResult, MigrationError> = Effect.fn("Migrations.apply")(function* (
  options: ApplyMigrationsEffectOptions = {},
) {
  const databasePath = resolveDatabasePath(options.databasePath);
  const migrations = yield* Effect.tryPromise({
    try: () => loadMigrations(),
    catch: (cause) => new MigrationError({ cause, databasePath }),
  });

  if (options.dryRun) {
    const pending = yield* readPendingMigrationIds(databasePath, migrations);

    yield* Effect.logInfo(`Dry run against ${databasePath}`);

    if (pending.length === 0) {
      yield* Effect.logInfo("No pending migrations.");
    } else {
      for (const migrationId of pending) {
        yield* Effect.logInfo(`Pending ${migrationId}`);
      }
    }

    return {
      applied: [],
      databasePath,
      pending,
    };
  }

  const applied = yield* applyPendingMigrations(databasePath, migrations);

  if (applied.length === 0) {
    yield* Effect.logInfo(`No pending migrations for ${databasePath}.`);
  }

  // Logged once the transaction has committed, so a failed run reports no migration as applied.
  for (const migrationId of applied) {
    yield* Effect.logInfo(`Applied ${migrationId}`);
  }

  return {
    applied,
    databasePath,
    pending: [],
  };
});

/** Applies every migration to an in-memory database. */
export const validateMigrationsEffect: () => Effect.Effect<ValidationResult, MigrationError> = Effect.fn(
  "Migrations.validate",
)(function* () {
  const result = yield* applyMigrationsEffect({ databasePath: ":memory:" });

  return {
    validated: result.applied,
  };
});

/** Promise facade over applyMigrationsEffect; `log` receives each log line. Rejects with MigrationError. */
export function applyMigrations(options: ApplyMigrationsOptions = {}): Promise<ApplyMigrationsResult> {
  return Effect.runPromise(
    applyMigrationsEffect({ databasePath: options.databasePath, dryRun: options.dryRun }).pipe(
      Effect.provide(logLinesTo(options.log)),
    ),
  );
}

/** Promise facade over validateMigrationsEffect; `log` receives each log line. Rejects with MigrationError. */
export function validateMigrations(options: ValidateMigrationsOptions = {}): Promise<ValidationResult> {
  return Effect.runPromise(validateMigrationsEffect().pipe(Effect.provide(logLinesTo(options.log))));
}

function logLinesTo(log: ((line: string) => void) | undefined): Layer.Layer<never> {
  return Logger.layer(
    log === undefined ? [] : [Logger.make(({ message }) => log(Arr.ensure(message).map(formatLogPart).join(" ")))],
  );
}

function formatLogPart(part: unknown): string {
  return Predicate.isError(part) ? part.message : String(part);
}

const applyPendingMigrations = Effect.fnUntraced(function* (
  databasePath: string,
  migrations: ReadonlyArray<LoadedMigration>,
) {
  const database = yield* acquireSQLiteConnection(
    { databasePath },
    (cause) => new MigrationError({ cause, databasePath }),
  );
  const pendingMigrations = yield* Effect.try({
    try: () => {
      database.exec(CREATE_MIGRATIONS_TABLE_SQL);
      const appliedIds = getAppliedMigrationIds(database);

      return migrations.filter((migration) => !appliedIds.has(migration.id));
    },
    catch: (cause) => new MigrationError({ cause, databasePath }),
  });

  if (pendingMigrations.length === 0) {
    return [];
  }

  let runningMigrationId: string | undefined;

  yield* Effect.try({
    try: () => {
      const insertAppliedMigration = database.prepare(
        `INSERT INTO ${MIGRATIONS_TABLE_NAME} (id, file_name, applied_at) VALUES (?, ?, ?);`,
      );

      database.transaction((currentDatabase) => {
        for (const migration of pendingMigrations) {
          runningMigrationId = migration.id;
          currentDatabase.exec(migration.sql);
          insertAppliedMigration.run(migration.id, migration.fileName, new Date().toISOString());
        }

        runningMigrationId = undefined;
      });
    },
    catch: (cause) => new MigrationError({ cause, databasePath, migrationId: runningMigrationId }),
  });

  return pendingMigrations.map((migration) => migration.id);
}, Effect.scoped);

const readPendingMigrationIds = Effect.fnUntraced(function* (
  databasePath: string,
  migrations: ReadonlyArray<LoadedMigration>,
) {
  if (databasePath !== ":memory:" && !(yield* Effect.promise(() => pathExists(databasePath)))) {
    return migrations.map((migration) => migration.id);
  }

  const database = yield* acquireSQLiteConnection(
    { createDirectory: false, databasePath },
    (cause) => new MigrationError({ cause, databasePath }),
  );
  const appliedIds = yield* Effect.try({
    try: () => getAppliedMigrationIds(database),
    catch: (cause) => new MigrationError({ cause, databasePath }),
  });

  return migrations
    .values()
    .filter((migration) => !appliedIds.has(migration.id))
    .map((migration) => migration.id)
    .toArray();
}, Effect.scoped);

function getAppliedMigrationIds(database: SQLiteConnection): Set<string> {
  if (!tableExists(database, MIGRATIONS_TABLE_NAME)) {
    return new Set();
  }

  const rows = database.prepare(`SELECT id FROM ${MIGRATIONS_TABLE_NAME} ORDER BY id ASC;`).all<AppliedMigrationRow>();

  return new Set(rows.map((row) => row.id));
}

function tableExists(database: SQLiteConnection, tableName: string): boolean {
  const row = database
    .prepare("SELECT 1 AS found FROM sqlite_master WHERE type = 'table' AND name = ? LIMIT 1;")
    .get<{ found?: number }>(tableName);

  return row?.found === 1;
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}
