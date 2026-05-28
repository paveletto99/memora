import { describe, expect, it } from "vitest";

import { createCandidateHydrator, hydrateCandidates } from "./hydration.js";
import type { CandidateHydrationDependencies, Memory } from "./types.js";

const BASE_TIMESTAMP = "2026-05-20T09:00:00.000Z";

describe("hydrateCandidates", () => {
  it("hydrates fused hits with memory, excerpt, and retrieval signals", async () => {
    const dependencies = createDependencies();

    const hydrated = await hydrateCandidates(
      [
        {
          chunkId: "chunk-a",
          denseRank: 2,
          denseScore: 0.88,
          id: "chunk-a",
          lexicalRank: 1,
          lexicalScore: -2.3,
          memoryId: "memory-a",
          score: 0.042,
        },
      ],
      dependencies,
    );

    expect(hydrated).toEqual([
      expect.objectContaining({
        chunkId: "chunk-a",
        memory: expect.objectContaining({ id: "memory-a" }),
        relevantExcerpt: "Use MCP for agent memory retrieval.",
        retrievalSignals: {
          denseRank: 2,
          denseScore: 0.88,
          lexicalRank: 1,
          lexicalScore: -2.3,
          rrfScore: 0.042,
        },
      }),
    ]);
  });

  it("skips stale hits whose memory or chunk no longer exists", async () => {
    const hydrated = await createCandidateHydrator(createDependencies()).hydrateCandidates([
      { chunkId: "missing-chunk", id: "missing-chunk", memoryId: "memory-a", score: 0.03 },
      { chunkId: "chunk-b", id: "chunk-b", memoryId: "missing-memory", score: 0.02 },
    ]);

    expect(hydrated).toEqual([]);
  });
});

function createDependencies(): CandidateHydrationDependencies {
  const memories = new Map<string, Memory>([
    [
      "memory-a",
      {
        body: "Agents should retrieve memory through MCP tools.",
        confidence: "high",
        createdAt: BASE_TIMESTAMP,
        createdBy: "user-1",
        id: "memory-a",
        status: "approved",
        summary: "Use MCP for agent memory retrieval.",
        tags: [],
        teamId: "team-1",
        title: "Use MCP for agent memory",
        type: "decision",
        updatedAt: BASE_TIMESTAMP,
        visibility: "team",
      },
    ],
  ]);

  return {
    chunks: {
      listMemoryChunksByMemoryId({ memoryId }) {
        if (memoryId !== "memory-a") {
          return [];
        }

        return [
          {
            chunkText: "Use MCP for agent memory retrieval.",
            id: "chunk-a",
            memoryId,
          },
        ];
      },
    },
    memories: {
      getMemoryById(id) {
        return memories.get(id) ?? null;
      },
    },
  };
}
