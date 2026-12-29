import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";

export type SQLiteParameter = ArrayBuffer | Uint8Array | bigint | boolean | null | number | string;

export type SQLiteStatement = {
  all<TRow = unknown>(...parameters: Array<SQLiteParameter>): Array<TRow>;
  get<TRow = unknown>(...parameters: Array<SQLiteParameter>): TRow | undefined;
  run(...parameters: Array<SQLiteParameter>): SQLiteRunResult;
};

export type SQLiteRunResult = {
  changes: number;
  lastInsertRowid: bigint | number;
};

type SQLiteDriverDatabase = {
  close(): void;
  exec(sql: string): SQLiteDriverDatabase;
  loadExtension(file: string, entrypoint?: string): void;
  pragma(source: string): void;
  prepare(sql: string): SQLiteStatement;
  transaction<T>(callback: (callback: (connection: SQLiteConnection) => T) => T): {
    (callback: (connection: SQLiteConnection) => T): T;
    immediate(callback: (connection: SQLiteConnection) => T): T;
  };
};

type SQLiteDriverDatabaseConstructor = new (
  databasePath: string,
  options?: {
    timeout?: number;
  },
) => SQLiteDriverDatabase;

export type SQLiteConnection = {
  close(): void;
  databasePath: string;
  exec(sql: string): void;
  prepare(sql: string): SQLiteStatement;
  transaction<T>(callback: (connection: SQLiteConnection) => T): T;
};

export type OpenSQLiteConnectionOptions = {
  databasePath?: string;
  createDirectory?: boolean;
  enableForeignKeys?: boolean;
  enableWriteAheadLogging?: boolean;
};

export const DEFAULT_DATABASE_PATH = resolve(process.cwd(), ".memora", "memora.sqlite");

const require = createRequire(import.meta.url);

export function resolveDatabasePath(databasePath?: string): string {
  if (!databasePath || databasePath.trim().length === 0) {
    return DEFAULT_DATABASE_PATH;
  }

  if (databasePath === ":memory:") {
    return databasePath;
  }

  return resolve(databasePath);
}

export async function openSQLiteConnection(options: OpenSQLiteConnectionOptions = {}): Promise<SQLiteConnection> {
  const databasePath = resolveDatabasePath(options.databasePath);

  if (databasePath !== ":memory:" && options.createDirectory !== false) {
    await mkdir(dirname(databasePath), { recursive: true });
  }

  try {
    // better-sqlite3 ships no type declarations; SQLiteDriverDatabaseConstructor declares the part of
    // its API this module uses. Loaded here so a missing native binding gets the error below.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- require() returns any
    const SQLiteDatabase = require("better-sqlite3") as SQLiteDriverDatabaseConstructor;
    const rawDatabase = new SQLiteDatabase(databasePath, {
      timeout: 5000,
    });

    await loadSQLiteVecExtension(rawDatabase);

    if (options.enableForeignKeys ?? true) {
      rawDatabase.pragma("foreign_keys = ON");
    }

    if ((options.enableWriteAheadLogging ?? true) && databasePath !== ":memory:") {
      rawDatabase.pragma("journal_mode = WAL");
    }

    rawDatabase.pragma("busy_timeout = 5000");

    return createSQLiteConnection(rawDatabase, databasePath);
  } catch (error) {
    const details = error instanceof Error ? error.message : String(error);

    throw new Error(
      `Unable to open SQLite database at ${databasePath}. Ensure better-sqlite3 and sqlite-vec are installed and their native bindings are available. ${details}`,
      { cause: error },
    );
  }
}

async function loadSQLiteVecExtension(database: SQLiteDriverDatabase): Promise<void> {
  const sqliteVec = await import("sqlite-vec");
  sqliteVec.load(database);

  const version = database.prepare("SELECT vec_version() AS version;").get<{
    version?: string;
  }>();

  if (!version?.version) {
    throw new Error("sqlite-vec loaded, but vec_version() returned no version.");
  }
}

function createSQLiteConnection(database: SQLiteDriverDatabase, databasePath: string): SQLiteConnection {
  const connection: SQLiteConnection = {
    close(): void {
      database.close();
    },
    databasePath,
    exec(sql: string): void {
      database.exec(sql);
    },
    prepare(sql: string): SQLiteStatement {
      return database.prepare(sql);
    },
    transaction<T>(callback: (currentConnection: SQLiteConnection) => T): T {
      const transaction = database.transaction((currentCallback: (transactionConnection: SQLiteConnection) => T) =>
        currentCallback(connection),
      );

      return transaction.immediate(callback);
    },
  };

  return connection;
}
