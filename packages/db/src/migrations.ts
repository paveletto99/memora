import { access, readdir, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
    openSQLiteConnection,
    resolveDatabasePath,
    type SQLiteConnection
} from "./sqlite.js";

type AppliedMigrationRow = {
  id: string;
};

export type LoadedMigration = {
  fileName: string;
  filePath: string;
  id: string;
  optional: boolean;
  sql: string;
};

export type ApplyMigrationsOptions = {
  databasePath?: string;
  dryRun?: boolean;
  includeOptional?: boolean;
  log?: (line: string) => void;
};

export type ApplyMigrationsResult = {
  applied: string[];
  databasePath: string;
  pending: string[];
  skipped: string[];
};

export type ValidateMigrationsOptions = {
  includeOptional?: boolean;
  log?: (line: string) => void;
};

export type ValidationResult = {
  skipped: string[];
  validated: string[];
};

const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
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

export async function loadMigrations(): Promise<LoadedMigration[]> {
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
        optional: fileName.endsWith(".optional.sql"),
        sql,
      } satisfies LoadedMigration;
    }),
  );
}

export async function applyMigrations(
  options: ApplyMigrationsOptions = {},
): Promise<ApplyMigrationsResult> {
  const log = options.log ?? (() => undefined);
  const databasePath = resolveDatabasePath(options.databasePath);
  const includeOptional = options.includeOptional ?? false;
  const allMigrations = await loadMigrations();
  const selectedMigrations = allMigrations.filter(
    migration => includeOptional || !migration.optional,
  );
  const skipped = allMigrations
    .filter(migration => migration.optional && !includeOptional)
    .map(migration => migration.id);

  if (options.dryRun) {
    const pending = await getPendingMigrationIds(databasePath, selectedMigrations);

    log(`Dry run against ${databasePath}`);

    if (pending.length === 0) {
      log("No pending migrations.");
    } else {
      for (const migrationId of pending) {
        log(`Pending ${migrationId}`);
      }
    }

    if (skipped.length > 0) {
      log(`Skipped optional migrations: ${skipped.join(", ")}`);
    }

    return {
      applied: [],
      databasePath,
      pending,
      skipped,
    };
  }

  const database = await openSQLiteConnection({
    databasePath,
    enableVectorExtension: includeOptional,
  });

  try {
    database.exec(CREATE_MIGRATIONS_TABLE_SQL);

    const appliedIds = getAppliedMigrationIds(database);
    const pendingMigrations = selectedMigrations.filter(
      migration => !appliedIds.has(migration.id),
    );

    if (pendingMigrations.length === 0) {
      log(`No pending migrations for ${databasePath}.`);

      if (skipped.length > 0) {
        log(`Skipped optional migrations: ${skipped.join(", ")}`);
      }

      return {
        applied: [],
        databasePath,
        pending: [],
        skipped,
      };
    }

    const insertAppliedMigration = database.prepare(
      `INSERT INTO ${MIGRATIONS_TABLE_NAME} (id, file_name, applied_at) VALUES (?, ?, ?);`,
    );
    const applied: string[] = [];

    database.transaction(currentDatabase => {
      for (const migration of pendingMigrations) {
        currentDatabase.exec(migration.sql);
        insertAppliedMigration.run(migration.id, migration.fileName, new Date().toISOString());
        applied.push(migration.id);
        log(`Applied ${migration.id}`);
      }
    });

    if (skipped.length > 0) {
      log(`Skipped optional migrations: ${skipped.join(", ")}`);
    }

    return {
      applied,
      databasePath,
      pending: [],
      skipped,
    };
  } finally {
    database.close();
  }
}

export async function validateMigrations(
  options: ValidateMigrationsOptions = {},
): Promise<ValidationResult> {
  const result = await applyMigrations({
    databasePath: ":memory:",
    includeOptional: options.includeOptional,
    log: options.log,
  });

  return {
    skipped: result.skipped,
    validated: result.applied,
  };
}

async function getPendingMigrationIds(
  databasePath: string,
  selectedMigrations: LoadedMigration[],
): Promise<string[]> {
  if (databasePath !== ":memory:" && !(await pathExists(databasePath))) {
    return selectedMigrations.map(migration => migration.id);
  }

  const database = await openSQLiteConnection({
    createDirectory: false,
    databasePath,
    enableVectorExtension: selectedMigrations.some(migration => migration.optional),
  });

  try {
    const appliedIds = getAppliedMigrationIds(database);

    return selectedMigrations
      .filter(migration => !appliedIds.has(migration.id))
      .map(migration => migration.id);
  } finally {
    database.close();
  }
}

function getAppliedMigrationIds(database: SQLiteConnection): Set<string> {
  if (!tableExists(database, MIGRATIONS_TABLE_NAME)) {
    return new Set();
  }

  const rows = database.prepare(`SELECT id FROM ${MIGRATIONS_TABLE_NAME} ORDER BY id ASC;`).all() as AppliedMigrationRow[];

  return new Set(rows.map(row => row.id));
}

function tableExists(database: SQLiteConnection, tableName: string): boolean {
  const row = database
    .prepare("SELECT 1 AS found FROM sqlite_master WHERE type = 'table' AND name = ? LIMIT 1;")
    .get(tableName) as { found?: number } | undefined;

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
