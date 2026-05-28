import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  applyMigrations,
  createJobRunRepository,
  createMemoryArtifactRepository,
  createMemoryChunkRepository,
  createMemoryRepository,
  type MemoryChunkVectorRepository,
  openSQLiteConnection,
  type SQLiteConnection,
} from "@memora/db";
import { describe, expect, it, vi } from "vitest";
import { createMemoraWorkerServices, createQueuedJobRun, type WorkerRepositories } from "./worker.js";

const NOW = "2026-05-28T12:00:00.000Z";
const TIMESTAMP = "2026-05-28T10:00:00.000Z";

type TestHarness = {
  cleanup(): Promise<void>;
  connection: SQLiteConnection;
  repositories: WorkerRepositories;
};

describe("createMemoraWorkerServices", () => {
  it("extracts one draft memory candidate from an artifact and marks the job succeeded", async () => {
    const harness = await createHarness();

    try {
      harness.repositories.memoryArtifacts.createMemoryArtifact({
        createdAt: TIMESTAMP,
        createdBy: "user-1",
        id: "artifact-1",
        projectId: "project-1",
        rawTextPath: "artifacts/artifact-1.md",
        sourceType: "llm_thread",
        suggestedVisibility: "team",
        teamId: "team-1",
        title: "MCP retrieval decision",
        updatedAt: TIMESTAMP,
      });
      const job = harness.repositories.jobRuns.createJobRun(
        createQueuedJobRun({
          createdBy: "user-1",
          id: "job-extract-1",
          projectId: "project-1",
          queuedAt: TIMESTAMP,
          sourceArtifactId: "artifact-1",
          teamId: "team-1",
          type: "memory_candidate_extraction",
        }),
      );
      const services = createMemoraWorkerServices({
        artifactTextStore: {
          readArtifactText() {
            return "Decision: Agents should retrieve approved memories through MCP tools before answering.";
          },
        },
        now: () => new Date(NOW),
        repositories: harness.repositories,
      });

      const result = await services.runJob(job.id);
      const memories = harness.repositories.memories.listMemories({ teamId: "team-1" });

      expect(result.job).toMatchObject({
        attempts: 1,
        finishedAt: NOW,
        id: "job-extract-1",
        startedAt: NOW,
        status: "succeeded",
      });
      expect(result.result).toMatchObject({
        created: true,
        sourceArtifactId: "artifact-1",
      });
      expect(memories).toEqual([
        expect.objectContaining({
          confidence: "medium",
          projectId: "project-1",
          sourceArtifactId: "artifact-1",
          sourceSpan: "artifact:full",
          status: "draft",
          teamId: "team-1",
          title: "MCP retrieval decision",
          type: "decision",
          visibility: "team",
        }),
      ]);
    } finally {
      await harness.cleanup();
    }
  });

  it("chunks approved memory once and makes it searchable through the lexical adapter", async () => {
    const harness = await createHarness();

    try {
      harness.repositories.memories.createMemory({
        body: "Use approved memory through MCP tools.\n\nKeep GraphQL for UI and admin workflows.",
        confidence: "high",
        createdAt: TIMESTAMP,
        createdBy: "user-1",
        id: "memory-1",
        projectId: "project-1",
        status: "approved",
        summary: "Agents use MCP for approved memory.",
        teamId: "team-1",
        title: "Use MCP retrieval",
        type: "decision",
        updatedAt: TIMESTAMP,
        visibility: "team",
      });
      const services = createMemoraWorkerServices({
        artifactTextStore: { readArtifactText: () => "unused" },
        now: () => new Date(NOW),
        repositories: harness.repositories,
      });

      const firstResult = await services.chunkMemory({ memoryId: "memory-1" });
      const secondResult = await services.chunkMemory({ memoryId: "memory-1" });
      const lexicalResults = harness.repositories.memoryChunks.searchMemoryChunksLexical('"MCP" OR "GraphQL"', {
        teamId: "team-1",
      });

      expect(firstResult).toEqual({ chunksCreated: 1, memoryId: "memory-1" });
      expect(secondResult).toEqual({ chunksCreated: 0, memoryId: "memory-1", skippedReason: "already_chunked" });
      expect(lexicalResults.map((chunk) => chunk.memoryId)).toEqual(["memory-1"]);
    } finally {
      await harness.cleanup();
    }
  });

  it("indexes chunk embeddings with the configured vector repository", async () => {
    const upsertMemoryChunkVectors = vi.fn<MemoryChunkVectorRepository["upsertMemoryChunkVectors"]>((input) =>
      input.map((vector) => ({
        chunkId: vector.chunkId,
        embeddingDimension: vector.embeddingDimension,
        embeddingModel: vector.embeddingModel,
        projectId: vector.projectId,
        teamId: vector.teamId,
        vectorCreatedAt: vector.vectorCreatedAt,
      })),
    );
    const harness = await createHarness({
      memoryChunkVectors: {
        deleteMemoryChunkVectorsByChunkIds() {},
        searchMemoryChunksVector() {
          return [];
        },
        upsertMemoryChunkVectors,
      },
    });

    try {
      harness.repositories.memories.createMemory({
        body: "Retrieve approved memory before answering user questions.",
        createdAt: TIMESTAMP,
        createdBy: "user-1",
        id: "memory-embed",
        status: "approved",
        summary: "Retrieve memory first.",
        teamId: "team-1",
        title: "Retrieve memory first",
        type: "procedure",
        updatedAt: TIMESTAMP,
        visibility: "team",
      });
      harness.repositories.memoryChunks.createMemoryChunks([
        {
          chunkIndex: 0,
          chunkText: "Retrieve approved memory before answering user questions.",
          createdAt: TIMESTAMP,
          id: "chunk-embed-0",
          memoryId: "memory-embed",
          memoryStatus: "approved",
          memoryType: "procedure",
          teamId: "team-1",
          updatedAt: TIMESTAMP,
        },
      ]);
      const services = createMemoraWorkerServices({
        artifactTextStore: { readArtifactText: () => "unused" },
        now: () => new Date(NOW),
        repositories: harness.repositories,
      });

      const result = await services.indexMemoryEmbeddings({ memoryId: "memory-embed" });

      expect(result).toEqual({
        chunksIndexed: 1,
        embeddingDimension: 1536,
        embeddingModel: "text-embedding-3-small",
        memoryId: "memory-embed",
      });
      expect(upsertMemoryChunkVectors).toHaveBeenCalledWith([
        expect.objectContaining({
          chunkId: "chunk-embed-0",
          embedding: expect.any(Float32Array),
          embeddingDimension: 1536,
          embeddingModel: "text-embedding-3-small",
          teamId: "team-1",
          vectorCreatedAt: NOW,
        }),
      ]);
    } finally {
      await harness.cleanup();
    }
  });
});

async function createHarness(options: { memoryChunkVectors?: MemoryChunkVectorRepository } = {}): Promise<TestHarness> {
  const tempDirectory = await mkdtemp(join(tmpdir(), "memora-worker-"));
  const databasePath = join(tempDirectory, "memora.sqlite");

  await applyMigrations({ databasePath });

  const connection = await openSQLiteConnection({ databasePath });
  const repositories: WorkerRepositories = {
    jobRuns: createJobRunRepository(connection),
    memories: createMemoryRepository(connection),
    memoryArtifacts: createMemoryArtifactRepository(connection),
    memoryChunks: createMemoryChunkRepository(connection),
    memoryChunkVectors: options.memoryChunkVectors,
  };

  return {
    async cleanup(): Promise<void> {
      connection.close();
      await rm(tempDirectory, { force: true, recursive: true });
    },
    connection,
    repositories,
  };
}
