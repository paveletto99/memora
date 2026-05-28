import { describe, expect, it } from "vitest";

import { createMemoryConflictDetector, detectConflicts } from "./conflicts.js";
import type { HydratedRetrievalCandidate, Memory } from "./types.js";

const BASE_TIMESTAMP = "2026-05-20T09:00:00.000Z";

describe("detectConflicts", () => {
  it("detects superseded memories", () => {
    const conflicts = detectConflicts([
      createCandidate(createMemory({ id: "memory-old", title: "Use SQLite for local storage" })),
      createCandidate(
        createMemory({
          id: "memory-new",
          supersedesMemoryId: "memory-old",
          title: "Use SQLite for local storage",
          updatedAt: "2026-05-21T09:00:00.000Z",
        }),
      ),
    ]);

    expect(conflicts).toContainEqual(
      expect.objectContaining({
        conflictType: "superseded_memory",
        memoryAId: "memory-new",
        memoryBId: "memory-old",
        severity: "medium",
      }),
    );
  });

  it("detects contradictory guidance on the same topic", () => {
    const conflicts = detectConflicts([
      createCandidate(
        createMemory({
          body: "Use SQLite for local-first memory storage.",
          id: "memory-use-sqlite",
          summary: "Use SQLite for local-first memory storage.",
          title: "SQLite memory storage",
          type: "decision",
        }),
      ),
      createCandidate(
        createMemory({
          body: "Do not use SQLite for production memory storage.",
          id: "memory-avoid-sqlite",
          summary: "Do not use SQLite for production memory storage.",
          title: "SQLite memory storage",
          type: "decision",
        }),
      ),
    ]);

    expect(conflicts).toContainEqual(
      expect.objectContaining({
        conflictType: "contradictory_decision",
        memoryAId: "memory-use-sqlite",
        memoryBId: "memory-avoid-sqlite",
        severity: "high",
      }),
    );
  });

  it("detects scope mismatch and stale memories", () => {
    const detector = createMemoryConflictDetector({ staleUpdatedBefore: "2026-05-01T00:00:00.000Z" });

    const conflicts = detector.detectConflicts([
      createCandidate(
        createMemory({
          id: "memory-auth",
          projectId: "AUTH",
          summary: "Use MCP for agent memory retrieval.",
          title: "MCP retrieval policy",
          updatedAt: "2026-04-20T00:00:00.000Z",
        }),
      ),
      createCandidate(
        createMemory({
          id: "memory-billing",
          projectId: "BILLING",
          summary: "Use MCP for agent memory retrieval.",
          title: "MCP retrieval policy",
          updatedAt: "2026-05-20T00:00:00.000Z",
        }),
      ),
    ]);

    expect(conflicts.map((conflict) => conflict.conflictType)).toEqual(
      expect.arrayContaining(["scope_mismatch", "stale_memory"]),
    );
  });
});

function createCandidate(memory: Memory): HydratedRetrievalCandidate {
  return {
    chunkId: `${memory.id}-chunk`,
    memory,
    relevantExcerpt: memory.summary,
    retrievalSignals: {
      rrfScore: 0.1,
    },
  };
}

function createMemory(overrides: Partial<Memory>): Memory {
  return {
    body: "Memory body.",
    confidence: "medium",
    createdAt: BASE_TIMESTAMP,
    createdBy: "user-1",
    id: "memory-1",
    status: "approved",
    summary: "Memory summary.",
    tags: [],
    teamId: "team-1",
    title: "Memory title",
    type: "decision",
    updatedAt: BASE_TIMESTAMP,
    visibility: "team",
    ...overrides,
  };
}
