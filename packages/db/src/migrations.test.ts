import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { applyMigrations, MIGRATIONS_TABLE_NAME } from "./migrations.js";
import { openSQLiteConnection } from "./sqlite.js";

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
});
