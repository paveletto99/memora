import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadMigrations, MIGRATIONS_TABLE_NAME } from "./migrations.js";
import { openSQLiteConnection } from "./sqlite.js";

const PACKAGE_ROOT = resolve(import.meta.dirname, "..");

// Each case starts Node with tsx, which takes about two seconds before the CLI runs.
describe("db CLI", { timeout: 20_000 }, () => {
  let tempDirectory = "";

  beforeEach(async () => {
    tempDirectory = await mkdtemp(join(tmpdir(), "memora-db-cli-"));
  });

  afterEach(async () => {
    await rm(tempDirectory, { force: true, recursive: true });
  });

  it("migrates the --database path when MEMORA_DB_DATABASE_PATH is not set", async () => {
    const databasePath = join(tempDirectory, "flag.sqlite");

    const result = runCli(["migrate", "--database", databasePath], environmentWithDatabasePath(undefined));

    expect(result.stderr).not.toContain("MEMORA_DB_DATABASE_PATH is not set");
    expect(result.status).toBe(0);
    expect(await readAppliedMigrationIds(databasePath)).toEqual(
      (await loadMigrations()).map((migration) => migration.id),
    );
  });

  it("prefers the --database flag over MEMORA_DB_DATABASE_PATH", () => {
    const flagDatabasePath = join(tempDirectory, "flag.sqlite");
    const environmentDatabasePath = join(tempDirectory, "environment.sqlite");

    const result = runCli(
      ["migrate", `--database=${flagDatabasePath}`],
      environmentWithDatabasePath(environmentDatabasePath),
    );

    expect(result.status).toBe(0);
    expect(existsSync(flagDatabasePath)).toBe(true);
    expect(existsSync(environmentDatabasePath)).toBe(false);
  });

  it("validates migrations without a database path", () => {
    const result = runCli(["validate"], environmentWithDatabasePath(undefined));

    expect(result.stderr).toContain("Validated");
    expect(result.status).toBe(0);
  });

  it("exits 1 and logs why when migrate has no database path", () => {
    const result = runCli(["migrate"], environmentWithDatabasePath(undefined));

    const reports = result.stderr.split("\n").filter((line) => line.includes("MEMORA_DB_DATABASE_PATH is not set"));
    expect(reports).toHaveLength(1);
    expect(result.stderr).toContain('"level":"ERROR","message":"MEMORA_DB_DATABASE_PATH is not set"');
    expect(result.stdout).toBe("");
    expect(result.status).toBe(1);
  });
});

function runCli(
  arguments_: Array<string>,
  environment: NodeJS.ProcessEnv,
): { status: number | null; stderr: string; stdout: string } {
  const result = spawnSync(process.execPath, ["--import", "tsx", "./src/cli.ts", ...arguments_], {
    cwd: PACKAGE_ROOT,
    encoding: "utf8",
    env: environment,
  });

  return { status: result.status, stderr: result.stderr, stdout: result.stdout };
}

// An empty value counts as unset and keeps the CLI's dotenv files from supplying one.
function environmentWithDatabasePath(databasePath: string | undefined): NodeJS.ProcessEnv {
  return { ...process.env, MEMORA_DB_DATABASE_PATH: databasePath ?? "" };
}

async function readAppliedMigrationIds(databasePath: string): Promise<Array<string>> {
  const connection = await openSQLiteConnection({ createDirectory: false, databasePath });

  try {
    return connection
      .prepare(`SELECT id FROM ${MIGRATIONS_TABLE_NAME} ORDER BY id ASC;`)
      .all<{ id: string }>()
      .map((row) => row.id);
  } finally {
    connection.close();
  }
}
