import { describe, expect, it } from "vitest";

import { loadMigrations } from "../migrations.js";
import { openSQLiteConnection, type SQLiteConnection } from "../sqlite.js";
import { createMemoryArtifactRepository } from "./memoryArtifactRepository.js";

const TIMESTAMP = "2026-05-28T10:00:00.000Z";

describe("createMemoryArtifactRepository", () => {
  it("creates, reads, and lists artifacts by source metadata", async () => {
    const connection = await openMigratedMemoryDatabase();

    try {
      const memoryArtifacts = createMemoryArtifactRepository(connection);

      const persisted = memoryArtifacts.createMemoryArtifact({
        contentHash: "sha256:artifact-1",
        createdAt: TIMESTAMP,
        createdBy: "user-1",
        id: "artifact-1",
        projectId: "project-1",
        rawTextPath: "artifacts/team-1/project-1/artifact-1.md",
        sourceType: "llm_thread",
        suggestedVisibility: "team",
        teamId: "team-1",
        title: "Retrieval design thread",
        updatedAt: TIMESTAMP,
      });

      memoryArtifacts.createMemoryArtifact({
        createdAt: "2026-05-27T10:00:00.000Z",
        createdBy: "user-2",
        id: "artifact-2",
        projectId: "project-2",
        rawTextPath: "artifacts/team-1/project-2/artifact-2.md",
        sourceType: "markdown",
        suggestedVisibility: "private",
        teamId: "team-1",
        title: "Private note",
        updatedAt: "2026-05-27T10:00:00.000Z",
      });

      expect(persisted).toEqual({
        contentHash: "sha256:artifact-1",
        createdAt: TIMESTAMP,
        createdBy: "user-1",
        id: "artifact-1",
        projectId: "project-1",
        rawTextPath: "artifacts/team-1/project-1/artifact-1.md",
        sourceType: "llm_thread",
        suggestedVisibility: "team",
        teamId: "team-1",
        title: "Retrieval design thread",
        updatedAt: TIMESTAMP,
      });
      expect(memoryArtifacts.getMemoryArtifactById("artifact-1")).toEqual(persisted);

      const listed = memoryArtifacts.listMemoryArtifacts({
        projectId: "project-1",
        sourceType: "llm_thread",
        suggestedVisibility: "team",
        teamId: "team-1",
      });
      expect(listed.map((artifact) => artifact.id)).toEqual(["artifact-1"]);
    } finally {
      connection.close();
    }
  });
});

async function openMigratedMemoryDatabase(): Promise<SQLiteConnection> {
  const connection = await openSQLiteConnection({ databasePath: ":memory:" });
  const migrations = await loadMigrations();

  for (const migration of migrations.filter((migration) => !migration.optional)) {
    connection.exec(migration.sql);
  }

  return connection;
}
