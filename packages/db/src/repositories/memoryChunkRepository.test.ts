import { describe, expect, it } from "vitest";

import { loadMigrations } from "../migrations.js";
import { openSQLiteConnection, type SQLiteConnection } from "../sqlite.js";
import { createMemoryChunkRepository } from "./memoryChunkRepository.js";
import { createMemoryRepository } from "./memoryRepository.js";

const TIMESTAMP = "2026-05-20T09:00:00.000Z";

describe("createMemoryChunkRepository", () => {
  it("filters lexical chunk search by status, project scope, memory type, and freshness", async () => {
    const connection = await openMigratedMemoryDatabase();

    try {
      const repositories = {
        memories: createMemoryRepository(connection),
        memoryChunks: createMemoryChunkRepository(connection),
      };

      repositories.memories.createMemory({
        body: "MCP retrieval decision body.",
        confidence: "high",
        createdAt: TIMESTAMP,
        createdBy: "user-1",
        id: "memory-project-1",
        projectId: "project-1",
        status: "approved",
        summary: "MCP retrieval decision.",
        teamId: "team-1",
        title: "MCP retrieval decision",
        type: "decision",
        updatedAt: TIMESTAMP,
        visibility: "team",
      });
      repositories.memories.createMemory({
        body: "MCP retrieval team procedure.",
        createdAt: TIMESTAMP,
        createdBy: "user-1",
        id: "memory-team-wide",
        status: "approved",
        summary: "MCP retrieval team procedure.",
        teamId: "team-1",
        title: "MCP retrieval procedure",
        type: "procedure",
        updatedAt: TIMESTAMP,
        visibility: "team",
      });
      repositories.memories.createMemory({
        body: "MCP retrieval other project decision.",
        createdAt: TIMESTAMP,
        createdBy: "user-1",
        id: "memory-project-2",
        projectId: "project-2",
        status: "approved",
        summary: "MCP retrieval other project decision.",
        teamId: "team-1",
        title: "MCP retrieval other project",
        type: "decision",
        updatedAt: TIMESTAMP,
        visibility: "team",
      });
      repositories.memories.createMemory({
        body: "MCP retrieval deprecated lesson.",
        createdAt: TIMESTAMP,
        createdBy: "user-1",
        id: "memory-deprecated",
        projectId: "project-1",
        status: "deprecated",
        summary: "MCP retrieval deprecated lesson.",
        teamId: "team-1",
        title: "MCP retrieval deprecated lesson",
        type: "failure_lesson",
        updatedAt: TIMESTAMP,
        visibility: "team",
      });

      repositories.memoryChunks.createMemoryChunks([
        {
          chunkIndex: 0,
          chunkText: "MCP retrieval belongs to project one.",
          createdAt: TIMESTAMP,
          id: "chunk-project-1",
          memoryId: "memory-project-1",
          memoryStatus: "approved",
          memoryType: "decision",
          projectId: "project-1",
          teamId: "team-1",
          updatedAt: TIMESTAMP,
        },
        {
          chunkIndex: 0,
          chunkText: "MCP retrieval is available to the whole team.",
          createdAt: TIMESTAMP,
          id: "chunk-team-wide",
          memoryId: "memory-team-wide",
          memoryStatus: "approved",
          memoryType: "procedure",
          teamId: "team-1",
          updatedAt: TIMESTAMP,
        },
        {
          chunkIndex: 0,
          chunkText: "MCP retrieval belongs to project two.",
          createdAt: TIMESTAMP,
          id: "chunk-project-2",
          memoryId: "memory-project-2",
          memoryStatus: "approved",
          memoryType: "decision",
          projectId: "project-2",
          teamId: "team-1",
          updatedAt: TIMESTAMP,
        },
        {
          chunkIndex: 0,
          chunkText: "MCP retrieval deprecated failure lesson.",
          createdAt: TIMESTAMP,
          id: "chunk-deprecated",
          memoryId: "memory-deprecated",
          memoryStatus: "deprecated",
          memoryType: "failure_lesson",
          projectId: "project-1",
          teamId: "team-1",
          updatedAt: TIMESTAMP,
        },
      ]);

      const projectScopedResults = repositories.memoryChunks.searchMemoryChunksLexical("MCP retrieval", {
        limit: 10,
        memoryStatuses: ["approved"],
        projectIds: ["project-1"],
        teamId: "team-1",
        updatedAfter: "2026-05-01T00:00:00.000Z",
      });
      expect(projectScopedResults.map((result) => result.id).sort()).toEqual(["chunk-project-1", "chunk-team-wide"]);

      const decisionOnlyResults = repositories.memoryChunks.searchMemoryChunksLexical("MCP retrieval", {
        limit: 10,
        memoryStatuses: ["approved"],
        memoryTypes: ["decision"],
        projectIds: ["project-1"],
        teamId: "team-1",
      });
      expect(decisionOnlyResults.map((result) => result.id)).toEqual(["chunk-project-1"]);

      const deprecatedResults = repositories.memoryChunks.searchMemoryChunksLexical("MCP retrieval", {
        limit: 10,
        memoryStatuses: ["deprecated"],
        projectIds: ["project-1"],
        teamId: "team-1",
      });
      expect(deprecatedResults.map((result) => result.id)).toEqual(["chunk-deprecated"]);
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
