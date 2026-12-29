import { InvalidStateError, UnauthorizedError } from "@memora/core/domain";
import {
  createMemoryArtifactRepository,
  createMemoryChunkRepository,
  createMemoryConflictRepository,
  createMemoryRepository,
  createRetrievalTraceRepository,
  createSkillRepository,
  loadMigrations,
  openSQLiteConnection,
} from "@memora/db";
import type {
  MemoryArtifactRepository,
  MemoryChunkRepository,
  MemoryChunkVectorRepository,
  MemoryConflictRepository,
  MemoryRepository,
  RetrievalTraceRepository,
  SkillRepository,
  SQLiteConnection,
} from "@memora/db";
import { describe, expect, it, vi } from "vitest";
import { createMemoraMcpServices } from "./server.js";

const NOW = "2026-05-25T12:00:00.000Z";
const TIMESTAMP = "2026-05-20T09:00:00.000Z";

type TestHarness = {
  cleanup(): Promise<void>;
  connection: SQLiteConnection;
  repositories: {
    memoryArtifacts: MemoryArtifactRepository;
    memoryChunks: MemoryChunkRepository;
    memoryChunkVectors?: MemoryChunkVectorRepository;
    memoryConflicts: MemoryConflictRepository;
    memories: MemoryRepository;
    retrievalTraces: RetrievalTraceRepository;
    skills: SkillRepository;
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
          metadata: expect.objectContaining({
            denseResultCount: 1,
            finalMemoryCount: 1,
            fusedResultCount: 1,
            intent: expect.any(String),
            lexicalResultCount: 0,
          }),
        }),
      ]);
    } finally {
      await harness.cleanup();
    }
  });

  it("rejects retrieval outside caller project scope before writing a trace", async () => {
    const harness = await createHarness();

    try {
      await expect(
        harness.services.retrieveMemory({
          projectIds: ["project-2"],
          query: "out of scope project memory",
          teamId: "team-1",
        }),
      ).rejects.toMatchObject({ _tag: "UnauthorizedError" });

      expect(harness.traceLogger).not.toHaveBeenCalled();
      expect(harness.repositories.retrievalTraces.listRetrievalTraces({ teamId: "team-1" })).toEqual([]);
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

      expect(() => harness.services.getMemory({ memoryId: "memory-private" })).toThrow(UnauthorizedError);

      try {
        harness.services.getMemory({ memoryId: "memory-private" });
      } catch (error) {
        expect(error).toBeInstanceOf(UnauthorizedError);
        expect(error).toMatchObject({ _tag: "UnauthorizedError" });
      }
    } finally {
      await harness.cleanup();
    }
  });

  it("creates a draft memory candidate with conservative defaults", async () => {
    const harness = await createHarness();

    try {
      createArtifact(harness, { id: "artifact-1" });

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
      createArtifact(harness, { id: "artifact-secret" });

      expect(() =>
        harness.services.createMemoryCandidate({
          body: "Store this API_KEY in memory.",
          sourceArtifactId: "artifact-secret",
          teamId: "team-1",
          visibility: "team",
        }),
      ).toThrow(InvalidStateError);

      try {
        harness.services.createMemoryCandidate({
          body: "Store this API_KEY in memory.",
          sourceArtifactId: "artifact-secret",
          teamId: "team-1",
          visibility: "team",
        });
      } catch (error) {
        expect(error).toBeInstanceOf(InvalidStateError);
        expect(error).toMatchObject({ _tag: "InvalidStateError" });
      }
    } finally {
      await harness.cleanup();
    }
  });

  it("returns source artifact metadata without raw artifact text", async () => {
    const harness = await createHarness();

    try {
      createArtifact(harness, {
        contentHash: "sha256-public",
        id: "artifact-public",
        rawTextPath: "memora://artifacts/artifact-public/raw.txt",
        title: "Public artifact",
      });
      createArtifact(harness, {
        createdBy: "another-user",
        id: "artifact-private",
        rawTextPath: "memora://artifacts/artifact-private/raw.txt",
        suggestedVisibility: "private",
        title: "Private artifact",
      });

      expect(harness.services.getMemoryArtifact({ artifactId: "artifact-public" })).toEqual({
        artifact: expect.objectContaining({
          contentHash: "sha256-public",
          id: "artifact-public",
          rawTextPath: "memora://artifacts/artifact-public/raw.txt",
          teamId: "team-1",
          title: "Public artifact",
        }),
      });
      expect(() => harness.services.getMemoryArtifact({ artifactId: "artifact-private" })).toThrow(UnauthorizedError);
    } finally {
      await harness.cleanup();
    }
  });

  it("returns an approved stored skill through getSkillPrompt", async () => {
    const harness = await createHarness();

    try {
      harness.repositories.skills.createSkill({
        approvedAt: TIMESTAMP,
        approvedBy: "reviewer-1",
        createdAt: TIMESTAMP,
        createdBy: "reviewer-1",
        description: "Prompt pattern for safe memory use.",
        id: "skill-1",
        name: "Safe Prompt Pattern",
        ownerTeamId: "team-1",
        projectId: "project-1",
        promptTemplate: "Use approved prompt patterns as reusable instructions only after validation.",
        requiredTools: ["retrieve_memory"],
        sourceMemoryIds: ["memory-source-1"],
        status: "approved",
        updatedAt: TIMESTAMP,
        version: "1.0.0",
      });

      const result = harness.services.getSkillPrompt({
        skillId: "skill-1",
        taskContext: "Investigate retrieval misses.",
      });

      expect(result).toEqual({
        prompt:
          "Use approved prompt patterns as reusable instructions only after validation.\n\nTask context:\nInvestigate retrieval misses.",
        requiredTools: ["retrieve_memory"],
        skillId: "skill-1",
        sourceMemoryIds: ["memory-source-1"],
        title: "Safe Prompt Pattern",
        version: "1.0.0",
      });
      expect(harness.services.getSkillResource({ skillId: "skill-1" })).toEqual({
        prompt: "Use approved prompt patterns as reusable instructions only after validation.",
        skill: expect.objectContaining({
          id: "skill-1",
          name: "Safe Prompt Pattern",
          status: "approved",
        }),
      });
    } finally {
      await harness.cleanup();
    }
  });

  it("resolves skill names to the latest approved stored version", async () => {
    const harness = await createHarness();

    try {
      harness.repositories.skills.createSkill({
        approvedAt: TIMESTAMP,
        approvedBy: "reviewer-1",
        createdAt: TIMESTAMP,
        createdBy: "reviewer-1",
        description: "Older prompt pattern.",
        id: "skill-safe-prompt-v1",
        isLatestApproved: false,
        name: "Safe Prompt Pattern",
        ownerTeamId: "team-1",
        projectId: "project-1",
        promptTemplate: "Older prompt.",
        requiredTools: ["retrieve_memory"],
        sourceMemoryIds: ["memory-source-1"],
        status: "approved",
        updatedAt: TIMESTAMP,
        version: "1.0.0",
      });
      harness.repositories.skills.createSkill({
        approvedAt: TIMESTAMP,
        approvedBy: "reviewer-2",
        createdAt: TIMESTAMP,
        createdBy: "reviewer-2",
        description: "Latest prompt pattern.",
        id: "skill-safe-prompt-v2",
        isLatestApproved: true,
        name: "Safe Prompt Pattern",
        ownerTeamId: "team-1",
        parentSkillId: "skill-safe-prompt-v1",
        projectId: "project-1",
        promptTemplate: "Latest prompt.",
        requiredTools: ["retrieve_memory", "read_file"],
        sourceMemoryIds: ["memory-source-1"],
        status: "approved",
        supersedesSkillId: "skill-safe-prompt-v1",
        updatedAt: TIMESTAMP,
        version: "1.1.0",
      });

      expect(harness.services.getSkillPrompt({ skillName: "Safe Prompt Pattern" })).toEqual({
        prompt: "Latest prompt.",
        requiredTools: ["retrieve_memory", "read_file"],
        skillId: "skill-safe-prompt-v2",
        sourceMemoryIds: ["memory-source-1"],
        title: "Safe Prompt Pattern",
        version: "1.1.0",
      });
    } finally {
      await harness.cleanup();
    }
  });

  it("rejects draft stored skills through getSkillPrompt", async () => {
    const harness = await createHarness();

    try {
      harness.repositories.skills.createSkill({
        createdAt: TIMESTAMP,
        createdBy: "agent-1",
        description: "Draft skill that still needs review.",
        id: "skill-draft",
        name: "Draft Skill",
        ownerTeamId: "team-1",
        projectId: "project-1",
        promptTemplate: "Draft prompt.",
        requiredTools: ["retrieve_memory"],
        sourceMemoryIds: ["memory-source-1"],
        status: "draft",
        updatedAt: TIMESTAMP,
        version: "0.1.0",
      });

      expect(() => harness.services.getSkillPrompt({ skillId: "skill-draft" })).toThrow(InvalidStateError);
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
      harness.repositories.skills.createSkill({
        approvedAt: TIMESTAMP,
        approvedBy: "reviewer-1",
        createdAt: TIMESTAMP,
        createdBy: "reviewer-1",
        description: "Existing approved skill.",
        id: "skill-existing-approved",
        isLatestApproved: true,
        name: "Skill: retrieve memory context",
        ownerTeamId: "team-1",
        projectId: "project-1",
        promptTemplate: "Existing approved prompt.",
        requiredTools: ["retrieve_memory"],
        sourceMemoryIds: ["memory-1"],
        status: "approved",
        updatedAt: TIMESTAMP,
        version: "1.1.0",
      });

      const result = harness.services.suggestSkillFromMemories({
        objective: "retrieve memory context",
        projectId: "project-1",
      });

      const persistedSkill = harness.repositories.skills.getSkillById(result.skillId);

      expect(result.status).toBe("draft");
      expect(result.memoryId).toBe(result.skillId);
      expect(result.sourceMemoryIds).toEqual(["memory-1", "memory-2"]);
      expect(persistedSkill).toMatchObject({
        ownerTeamId: "team-1",
        parentSkillId: "skill-existing-approved",
        projectId: "project-1",
        status: "draft",
        sourceMemoryIds: ["memory-1", "memory-2"],
        supersedesSkillId: "skill-existing-approved",
        version: "1.1.1",
      });
      expect(persistedSkill?.promptTemplate).toContain("Source memory IDs:");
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

  it("lists persisted open conflicts for visible project memories", async () => {
    const harness = await createHarness();

    try {
      harness.repositories.memories.createMemory({
        body: "Use GraphQL for UI workflows.",
        createdAt: TIMESTAMP,
        createdBy: "agent-1",
        id: "memory-a",
        projectId: "project-1",
        status: "approved",
        summary: "GraphQL is for UI/admin workflows.",
        teamId: "team-1",
        title: "GraphQL UI access",
        type: "decision",
        updatedAt: TIMESTAMP,
        visibility: "team",
      });
      harness.repositories.memories.createMemory({
        body: "Agents should use MCP tools.",
        createdAt: TIMESTAMP,
        createdBy: "agent-1",
        id: "memory-b",
        projectId: "project-1",
        status: "approved",
        summary: "MCP is the agent-facing access path.",
        teamId: "team-1",
        title: "MCP agent access",
        type: "decision",
        updatedAt: TIMESTAMP,
        visibility: "team",
      });
      harness.repositories.memoryConflicts.createMemoryConflict({
        conflictType: "scope_mismatch",
        detectedAt: TIMESTAMP,
        explanation: "One memory is UI/admin scoped and the other is agent scoped.",
        id: "conflict-1",
        memoryAId: "memory-a",
        memoryBId: "memory-b",
        projectId: "project-1",
        severity: "medium",
        status: "open",
        teamId: "team-1",
      });

      expect(harness.services.listMemoryConflicts({ projectId: "project-1" })).toEqual({
        conflicts: [
          {
            conflictType: "scope_mismatch",
            explanation: "One memory is UI/admin scoped and the other is agent scoped.",
            id: "conflict-1",
            memoryAId: "memory-a",
            memoryBId: "memory-b",
            severity: "medium",
          },
        ],
      });
    } finally {
      await harness.cleanup();
    }
  });
});

async function createHarness(options: CreateHarnessOptions = {}): Promise<TestHarness> {
  const traceLogger = vi.fn();
  const connection = await openSQLiteConnection({ databasePath: ":memory:" });
  const migrations = await loadMigrations();

  for (const migration of migrations) {
    connection.exec(migration.sql);
  }

  const repositories = {
    memoryArtifacts: createMemoryArtifactRepository(connection),
    memoryChunks: createMemoryChunkRepository(connection),
    memoryChunkVectors: options.memoryChunkVectors,
    memoryConflicts: createMemoryConflictRepository(connection),
    memories: createMemoryRepository(connection),
    retrievalTraces: createRetrievalTraceRepository(connection),
    skills: createSkillRepository(connection),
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

function createArtifact(
  harness: TestHarness,
  overrides: {
    contentHash?: string;
    createdBy?: string;
    id: string;
    projectId?: string;
    rawTextPath?: string;
    suggestedVisibility?: "org" | "private" | "team";
    title?: string;
  },
) {
  return harness.repositories.memoryArtifacts.createMemoryArtifact({
    contentHash: overrides.contentHash,
    createdAt: TIMESTAMP,
    createdBy: overrides.createdBy ?? "agent-1",
    id: overrides.id,
    projectId: overrides.projectId,
    rawTextPath: overrides.rawTextPath ?? `memora://artifacts/${overrides.id}/raw.txt`,
    sourceType: "llm_thread",
    suggestedVisibility: overrides.suggestedVisibility ?? "team",
    teamId: "team-1",
    title: overrides.title ?? "Test artifact",
    updatedAt: TIMESTAMP,
  });
}
