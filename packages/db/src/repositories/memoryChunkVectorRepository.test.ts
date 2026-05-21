import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { applyMigrations } from "../migrations.js";
import { openSQLiteConnection } from "../sqlite.js";
import { createDatabaseRepositories } from "./index.js";
import { createMemoryChunkVectorRepository, MEMORY_CHUNK_VECTOR_DIMENSION } from "./memoryChunkVectorRepository.js";

describe("createMemoryChunkVectorRepository", () => {
  it("upserts a vector for an existing memory chunk", async () => {
    const tempDirectory = await mkdtemp(join(tmpdir(), "memora-db-"));
    const databasePath = join(tempDirectory, "memora.sqlite");
    const timestamp = "2026-05-21T00:00:00.000Z";

    try {
      await applyMigrations({
        databasePath,
        includeOptional: true,
      });

      const connection = await openSQLiteConnection({
        databasePath,
        enableVectorExtension: true,
      });

      try {
        const repositories = createDatabaseRepositories(connection);
        const memoryChunkVectors = createMemoryChunkVectorRepository(connection);
        const embedding = new Float32Array(MEMORY_CHUNK_VECTOR_DIMENSION).fill(0.25);

        repositories.memories.createMemory({
          body: "Vector retrieval body.",
          createdAt: timestamp,
          createdBy: "user-1",
          id: "memory-1",
          status: "approved",
          summary: "Vector retrieval summary.",
          teamId: "team-1",
          title: "Vector retrieval title",
          type: "decision",
          updatedAt: timestamp,
          visibility: "team",
        });

        repositories.memoryChunks.createMemoryChunks([
          {
            chunkIndex: 0,
            chunkText: "Vector retrieval chunk text.",
            createdAt: timestamp,
            id: "chunk-1",
            memoryId: "memory-1",
            memoryStatus: "approved",
            memoryType: "decision",
            teamId: "team-1",
            updatedAt: timestamp,
          },
        ]);

        const [persistedVector] = memoryChunkVectors.upsertMemoryChunkVectors([
          {
            chunkId: "chunk-1",
            embedding,
            embeddingDimension: MEMORY_CHUNK_VECTOR_DIMENSION,
            embeddingModel: "text-embedding-3-small",
            teamId: "team-1",
            vectorCreatedAt: timestamp,
          },
        ]);

        expect(persistedVector).toEqual({
          chunkId: "chunk-1",
          embeddingDimension: MEMORY_CHUNK_VECTOR_DIMENSION,
          embeddingModel: "text-embedding-3-small",
          projectId: undefined,
          teamId: "team-1",
          vectorCreatedAt: timestamp,
        });
      } finally {
        connection.close();
      }
    } finally {
      await rm(tempDirectory, { force: true, recursive: true });
    }
  });
});
