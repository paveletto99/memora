import { describe, expect, it, vi } from "vitest";

import {
  createMemoryChunkRepository,
  createMemoryRepository,
  createRetrievalTraceRepository,
  loadMigrations,
  type MemoryChunkRepository,
  type MemoryChunkVectorRepository,
  type MemoryRepository,
  openSQLiteConnection,
  type RetrievalTraceRepository,
  type SQLiteConnection,
} from "../../db/dist/index.mjs";
import { createMemoraMcpServices, MemoraMcpError } from "./server.js";

const NOW = "2026-05-25T12:00:00.000Z";
const TIMESTAMP = "2026-05-20T09:00:00.000Z";

type TestHarness = {
  cleanup(): Promise<void>;
  connection: SQLiteConnection;
  repositories: {
    memoryChunks: MemoryChunkRepository;
    memoryChunkVectors?: MemoryChunkVectorRepository;
    memories: MemoryRepository;
    retrievalTraces: RetrievalTraceRepository;
  };
  services: ReturnType<typeof createMemoraMcpServices>;
  traceLogger: ReturnType<typeof vi.fn>;
};

type CreateHarnessOptions = {
  memoryChunkVectors?: MemoryChunkVectorRepository;
};

describe("createMemoraMcpServices", () => {
  it("retrieves approved memory and records omitted counts for excluded results", async () => {
    const harness = await createHarness();

    try {
      harness.repositories.memories.createMemory({
        body: "Agents should use MCP tools for approved team memory.",
        confidence: "high",
        createdAt: TIMESTAMP,
        createdBy: "agent-1",
        id: "memory-approved",
        status: "approved",
        summary: "Use MCP tools for approved memory access.",
        teamId: "team-1",
        title: "Use MCP tools",
        type: "decision",
        updatedAt: TIMESTAMP,
        visibility: "team",
      });
      harness.repositories.memoryChunks.createMemoryChunks([
        {
          chunkIndex: 0,
          chunkText: "Use MCP tools to access approved team memory.",
          createdAt: TIMESTAMP,
          id: "chunk-approved-0",
          memoryId: "memory-approved",
          memoryStatus: "approved",
          memoryType: "decision",
          teamId: "team-1",
          updatedAt: TIMESTAMP,
        },
        {
          chunkIndex: 1,
          chunkText: "MCP tools keep memory access constrained and auditable.",
          createdAt: TIMESTAMP,
          id: "chunk-approved-1",
          memoryId: "memory-approved",
          memoryStatus: "approved",
          memoryType: "decision",
          teamId: "team-1",
          updatedAt: TIMESTAMP,
        },
      ]);

      harness.repositories.memories.createMemory({
        body: "This private memory should not be visible.",
        createdAt: TIMESTAMP,
        createdBy: "another-user",
        id: "memory-private",
        status: "approved",
        summary: "Private guidance",
        teamId: "team-1",
        title: "Private guidance",
        type: "procedure",
        updatedAt: TIMESTAMP,
        visibility: "private",
      });
      harness.repositories.memoryChunks.createMemoryChunks([
        {
          chunkIndex: 0,
          chunkText: "MCP private memory should remain hidden from other users.",
          createdAt: TIMESTAMP,
          id: "chunk-private-0",
          memoryId: "memory-private",
          memoryStatus: "approved",
          memoryType: "procedure",
          teamId: "team-1",
          updatedAt: TIMESTAMP,
        },
      ]);

      harness.repositories.memories.createMemory({
        body: "This memory has expired.",
        createdAt: TIMESTAMP,
        createdBy: "agent-1",
        expiresAt: "2026-05-21T00:00:00.000Z",
        id: "memory-expired",
        status: "approved",
        summary: "Expired memory",
        teamId: "team-1",
        title: "Expired memory",
        type: "project_fact",
        updatedAt: TIMESTAMP,
        visibility: "team",
      });
      harness.repositories.memoryChunks.createMemoryChunks([
        {
          chunkIndex: 0,
          chunkText: "This expired memory still mentions MCP tools.",
          createdAt: TIMESTAMP,
          id: "chunk-expired-0",
          memoryId: "memory-expired",
          memoryStatus: "approved",
          memoryType: "project_fact",
          teamId: "team-1",
          updatedAt: TIMESTAMP,
        },
      ]);

      const packet = await harness.services.retrieveMemory({
        maxItems: 2,
        query: "MCP team memory",
        teamId: "team-1",
      });

      expect(packet.memories).toHaveLength(1);
      expect(packet.memories[0]).toMatchObject({
        chunkId: "chunk-approved-0",
        memoryId: "memory-approved",
        status: "approved",
        title: "Use MCP tools",
        type: "decision",
      });
      expect(packet.omitted).toEqual({
        duplicate: 1,
        lowScore: 0,
        stale: 1,
        unauthorized: 1,
      });
      expect(harness.traceLogger).toHaveBeenCalledWith(
        expect.objectContaining({
          finalMemoryIds: ["memory-approved"],
          lexicalResultIds: expect.arrayContaining([
            "chunk-approved-0",
            "chunk-approved-1",
            "chunk-private-0",
            "chunk-expired-0",
          ]),
          query: "MCP team memory",
          teamId: "team-1",
          userId: "agent-1",
        }),
      );
      expect(harness.repositories.retrievalTraces.listRetrievalTraces({ teamId: "team-1" })).toEqual([
        expect.objectContaining({
          finalMemoryIds: ["memory-approved"],
          lexicalResultIds: expect.arrayContaining([
            "chunk-approved-0",
            "chunk-approved-1",
            "chunk-private-0",
            "chunk-expired-0",
          ]),
          query: "MCP team memory",
          teamId: "team-1",
        }),
      ]);
    } finally {
      await harness.cleanup();
    }
  });

  it("uses dense vector results when a vector repository is configured", async () => {
    const vectorSearch = vi.fn<MemoryChunkVectorRepository["searchMemoryChunksVector"]>(() => [
      {
        chunkId: "chunk-dense-0",
        chunkIndex: 0,
        chunkText: "Agents should retrieve approved memory before answering.",
        createdAt: TIMESTAMP,
        distance: 0.1,
        embeddingDimension: 1536,
        embeddingModel: "text-embedding-3-small",
        id: "chunk-dense-0",
        memoryId: "memory-dense",
        memoryStatus: "approved",
        memoryType: "procedure",
        teamId: "team-1",
        updatedAt: TIMESTAMP,
        vectorCreatedAt: TIMESTAMP,
      },
    ]);
    const memoryChunkVectors: MemoryChunkVectorRepository = {
      deleteMemoryChunkVectorsByChunkIds() {},
      searchMemoryChunksVector: vectorSearch,
      upsertMemoryChunkVectors() {
        return [];
      },
    };
    const harness = await createHarness({ memoryChunkVectors });

    try {
      harness.repositories.memories.createMemory({
        body: "Agents should retrieve approved memory before answering.",
        confidence: "high",
        createdAt: TIMESTAMP,
        createdBy: "agent-1",
        id: "memory-dense",
        status: "approved",
        summary: "Retrieve approved memory before answering.",
        teamId: "team-1",
        title: "Retrieve approved memory",
        type: "procedure",
        updatedAt: TIMESTAMP,
        visibility: "team",
      });
      harness.repositories.memoryChunks.createMemoryChunks([
        {
          chunkIndex: 0,
          chunkText: "Agents should retrieve approved memory before answering.",
          createdAt: TIMESTAMP,
          id: "chunk-dense-0",
          memoryId: "memory-dense",
          memoryStatus: "approved",
          memoryType: "procedure",
          teamId: "team-1",
          updatedAt: TIMESTAMP,
        },
      ]);

      const packet = await harness.services.retrieveMemory({
        maxItems: 1,
        query: "semantic retrieval guidance",
        teamId: "team-1",
      });

      expect(vectorSearch).toHaveBeenCalledWith(
        expect.any(Float32Array),
        expect.objectContaining({ teamId: "team-1" }),
      );
      expect(packet.memories).toEqual([
        expect.objectContaining({
          chunkId: "chunk-dense-0",
          memoryId: "memory-dense",
          retrievalSignals: expect.objectContaining({
            denseRank: 1,
            denseScore: expect.closeTo(0.909091, 6),
          }),
        }),
      ]);
      expect(harness.repositories.retrievalTraces.listRetrievalTraces({ teamId: "team-1" })).toEqual([
        expect.objectContaining({
          denseResultIds: ["chunk-dense-0"],
          finalMemoryIds: ["memory-dense"],
        }),
      ]);
    } finally {
      await harness.cleanup();
    }
  });

  it("rejects getMemory for unauthorized private memory", async () => {
    const harness = await createHarness();

    try {
      harness.repositories.memories.createMemory({
        body: "Private team detail.",
        createdAt: TIMESTAMP,
        createdBy: "another-user",
        id: "memory-private",
        status: "approved",
        summary: "Private memory",
        teamId: "team-1",
        title: "Private memory",
        type: "decision",
        updatedAt: TIMESTAMP,
        visibility: "private",
      });

      expect(() => harness.services.getMemory({ memoryId: "memory-private" })).toThrow(MemoraMcpError);

      try {
        harness.services.getMemory({ memoryId: "memory-private" });
      } catch (error) {
        expect(error).toBeInstanceOf(MemoraMcpError);
        expect((error as MemoraMcpError).code).toBe("UnauthorizedError");
      }
    } finally {
      await harness.cleanup();
    }
  });

  it("creates a draft memory candidate with conservative defaults", async () => {
    const harness = await createHarness();

    try {
      const result = harness.services.createMemoryCandidate({
        sourceArtifactId: "artifact-1",
        teamId: "team-1",
        visibility: "team",
      });

      const persistedMemory = harness.repositories.memories.getMemoryById(result.memoryId);

      expect(result).toEqual({
        memoryId: result.memoryId,
        status: "draft",
      });
      expect(persistedMemory).toMatchObject({
        createdBy: "agent-1",
        sourceArtifactId: "artifact-1",
        status: "draft",
        teamId: "team-1",
        type: "open_question",
        visibility: "team",
      });
      expect(persistedMemory?.title).toContain("artifact-1");
    } finally {
      await harness.cleanup();
    }
  });

  it("rejects risky candidate content", async () => {
    const harness = await createHarness();

    try {
      expect(() =>
        harness.services.createMemoryCandidate({
          body: "Store this API_KEY in memory.",
          sourceArtifactId: "artifact-secret",
          teamId: "team-1",
          visibility: "team",
        }),
      ).toThrow(MemoraMcpError);

      try {
        harness.services.createMemoryCandidate({
          body: "Store this API_KEY in memory.",
          sourceArtifactId: "artifact-secret",
          teamId: "team-1",
          visibility: "team",
        });
      } catch (error) {
        expect(error).toBeInstanceOf(MemoraMcpError);
        expect((error as MemoraMcpError).code).toBe("InvalidStateError");
      }
    } finally {
      await harness.cleanup();
    }
  });

  it("returns an approved prompt pattern through getSkillPrompt", async () => {
    const harness = await createHarness();

    try {
      harness.repositories.memories.createMemory({
        body: "Use approved prompt patterns as reusable instructions only after validation.",
        createdAt: TIMESTAMP,
        createdBy: "agent-1",
        id: "skill-1",
        status: "approved",
        summary: "Prompt pattern for safe memory use.",
        teamId: "team-1",
        title: "Safe Prompt Pattern",
        type: "prompt_pattern",
        updatedAt: TIMESTAMP,
        visibility: "team",
      });

      const result = harness.services.getSkillPrompt({
        skillId: "skill-1",
        taskContext: "Investigate retrieval misses.",
      });

      expect(result).toEqual({
        prompt:
          "Use approved prompt patterns as reusable instructions only after validation.\n\nTask context:\nInvestigate retrieval misses.",
        skillId: "skill-1",
        sourceMemoryIds: ["skill-1"],
        title: "Safe Prompt Pattern",
      });
    } finally {
      await harness.cleanup();
    }
  });

  it("creates a draft skill candidate from approved project memories", async () => {
    const harness = await createHarness();

    try {
      harness.repositories.memories.createMemory({
        body: "Retrieve approved memories before generating context.",
        createdAt: TIMESTAMP,
        createdBy: "agent-1",
        id: "memory-1",
        projectId: "project-1",
        status: "approved",
        summary: "Retrieve approved memory first.",
        teamId: "team-1",
        title: "Retrieve approved memory",
        type: "procedure",
        updatedAt: TIMESTAMP,
        visibility: "team",
      });
      harness.repositories.memories.createMemory({
        body: "Use source references when composing context packets.",
        createdAt: TIMESTAMP,
        createdBy: "agent-1",
        id: "memory-2",
        projectId: "project-1",
        status: "approved",
        summary: "Source references matter.",
        teamId: "team-1",
        title: "Context packet references",
        type: "decision",
        updatedAt: TIMESTAMP,
        visibility: "team",
      });

      const result = harness.services.suggestSkillFromMemories({
        objective: "retrieve memory context",
        projectId: "project-1",
      });

      const persistedMemory = harness.repositories.memories.getMemoryById(result.memoryId);

      expect(result.status).toBe("draft");
      expect(result.sourceMemoryIds).toEqual(["memory-1", "memory-2"]);
      expect(persistedMemory).toMatchObject({
        projectId: "project-1",
        status: "draft",
        teamId: "team-1",
        type: "skill_candidate",
        visibility: "team",
      });
      expect(persistedMemory?.body).toContain("Source memory IDs:");
    } finally {
      await harness.cleanup();
    }
  });

  it("lists supersession conflicts for visible project memories", async () => {
    const harness = await createHarness();

    try {
      harness.repositories.memories.createMemory({
        body: "Old decision.",
        createdAt: TIMESTAMP,
        createdBy: "agent-1",
        id: "memory-old",
        projectId: "project-1",
        status: "approved",
        summary: "Old decision summary.",
        teamId: "team-1",
        title: "Old decision",
        type: "decision",
        updatedAt: TIMESTAMP,
        visibility: "team",
      });
      harness.repositories.memories.createMemory({
        body: "New decision.",
        createdAt: TIMESTAMP,
        createdBy: "agent-1",
        id: "memory-new",
        projectId: "project-1",
        status: "approved",
        summary: "New decision summary.",
        supersedesMemoryId: "memory-old",
        teamId: "team-1",
        title: "New decision",
        type: "decision",
        updatedAt: TIMESTAMP,
        visibility: "team",
      });

      const result = harness.services.listMemoryConflicts({ projectId: "project-1" });

      expect(result.conflicts).toEqual([
        {
          conflictType: "superseded_memory",
          explanation: "New decision supersedes Old decision. Prefer memory-new for current guidance.",
          id: "superseded:memory-old:memory-new",
          memoryAId: "memory-old",
          memoryBId: "memory-new",
          severity: "medium",
        },
      ]);
    } finally {
      await harness.cleanup();
    }
  });
});

async function createHarness(options: CreateHarnessOptions = {}): Promise<TestHarness> {
  const traceLogger = vi.fn();
  const connection = await openSQLiteConnection({ databasePath: ":memory:" });
  const migrations = await loadMigrations();

  for (const migration of migrations.filter((migration) => !migration.optional)) {
    connection.exec(migration.sql);
  }

  const repositories = {
    memoryChunks: createMemoryChunkRepository(connection),
    memoryChunkVectors: options.memoryChunkVectors,
    memories: createMemoryRepository(connection),
    retrievalTraces: createRetrievalTraceRepository(connection),
  };
  const services = createMemoraMcpServices({
    getCaller: () => ({
      projectIds: ["project-1"],
      teamId: "team-1",
      userId: "agent-1",
    }),
    logRetrievalTrace: traceLogger,
    now: () => new Date(NOW),
    repositories,
  });

  return {
    async cleanup(): Promise<void> {
      connection.close();
    },
    connection,
    repositories,
    services,
    traceLogger,
  };
}
