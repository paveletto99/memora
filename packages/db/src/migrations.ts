import { access, readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { openSQLiteConnection, resolveDatabasePath } from "./sqlite.js";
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

export type ApplyMigrationsOptions = {
  databasePath?: string;
  dryRun?: boolean;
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

export async function applyMigrations(options: ApplyMigrationsOptions = {}): Promise<ApplyMigrationsResult> {
  const log = options.log ?? (() => undefined);
  const databasePath = resolveDatabasePath(options.databasePath);
  const migrations = await loadMigrations();

  if (options.dryRun) {
    const pending = await getPendingMigrationIds(databasePath, migrations);

    log(`Dry run against ${databasePath}`);

    if (pending.length === 0) {
      log("No pending migrations.");
    } else {
      for (const migrationId of pending) {
        log(`Pending ${migrationId}`);
      }
    }

    return {
      applied: [],
      databasePath,
      pending,
    };
  }

  const database = await openSQLiteConnection({
    databasePath,
  });

  try {
    database.exec(CREATE_MIGRATIONS_TABLE_SQL);

    const appliedIds = getAppliedMigrationIds(database);
    const pendingMigrations = migrations.filter((migration) => !appliedIds.has(migration.id));

    if (pendingMigrations.length === 0) {
      log(`No pending migrations for ${databasePath}.`);

      return {
        applied: [],
        databasePath,
        pending: [],
      };
    }

    const insertAppliedMigration = database.prepare(
      `INSERT INTO ${MIGRATIONS_TABLE_NAME} (id, file_name, applied_at) VALUES (?, ?, ?);`,
    );
    const applied: Array<string> = [];

    database.transaction((currentDatabase) => {
      for (const migration of pendingMigrations) {
        currentDatabase.exec(migration.sql);
        insertAppliedMigration.run(migration.id, migration.fileName, new Date().toISOString());
        applied.push(migration.id);
        log(`Applied ${migration.id}`);
      }
    });

    return {
      applied,
      databasePath,
      pending: [],
    };
  } finally {
    database.close();
  }
}

export async function validateMigrations(options: ValidateMigrationsOptions = {}): Promise<ValidationResult> {
  const result = await applyMigrations({
    databasePath: ":memory:",
    log: options.log,
  });

  return {
    validated: result.applied,
  };
}

async function getPendingMigrationIds(
  databasePath: string,
  selectedMigrations: Array<LoadedMigration>,
): Promise<Array<string>> {
  if (databasePath !== ":memory:" && !(await pathExists(databasePath))) {
    return selectedMigrations.map((migration) => migration.id);
  }

  const database = await openSQLiteConnection({
    createDirectory: false,
    databasePath,
  });

  try {
    const appliedIds = getAppliedMigrationIds(database);

    return selectedMigrations
      .values()
      .filter((migration) => !appliedIds.has(migration.id))
      .map((migration) => migration.id)
      .toArray();
  } finally {
    database.close();
  }
}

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
