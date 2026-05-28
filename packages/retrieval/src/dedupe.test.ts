import { describe, expect, it } from "vitest";

import { createMemoryDeduper, dedupeByMemory } from "./dedupe.js";
import type { HydratedRetrievalCandidate, Memory } from "./types.js";

const BASE_TIMESTAMP = "2026-05-20T09:00:00.000Z";

describe("dedupeByMemory", () => {
  it("preserves ranked order while limiting chunks per memory", () => {
    const candidates = [
      createCandidate("memory-a", "chunk-a-1", 0.9),
      createCandidate("memory-b", "chunk-b-1", 0.8),
      createCandidate("memory-a", "chunk-a-2", 0.7),
      createCandidate("memory-a", "chunk-a-3", 0.6),
      createCandidate("memory-c", "chunk-c-1", 0.5),
    ];

    const deduped = dedupeByMemory(candidates);

    expect(deduped.map((candidate) => candidate.chunkId)).toEqual(["chunk-a-1", "chunk-b-1", "chunk-a-2", "chunk-c-1"]);
  });

  it("supports total output limits through the deduper interface", async () => {
    const deduper = createMemoryDeduper({ maxChunksPerMemory: 1 });

    const deduped = await deduper.dedupeByMemory(
      [createCandidate("memory-a", "chunk-a-1", 0.9), createCandidate("memory-b", "chunk-b-1", 0.8)],
      { maxTotalChunks: 1 },
    );

    expect(deduped.map((candidate) => candidate.chunkId)).toEqual(["chunk-a-1"]);
  });
});

function createCandidate(memoryId: string, chunkId: string, rrfScore: number): HydratedRetrievalCandidate {
  return {
    chunkId,
    memory: createMemory(memoryId),
    relevantExcerpt: `Excerpt for ${chunkId}`,
    retrievalSignals: {
      rrfScore,
    },
  };
}

function createMemory(id: string): Memory {
  return {
    body: `Body for ${id}`,
    confidence: "medium",
    createdAt: BASE_TIMESTAMP,
    createdBy: "user-1",
    id,
    status: "approved",
    summary: `Summary for ${id}`,
    tags: [],
    teamId: "team-1",
    title: `Title for ${id}`,
    type: "decision",
    updatedAt: BASE_TIMESTAMP,
    visibility: "team",
  };
}
