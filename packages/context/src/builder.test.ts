import { describe, expect, it } from "vitest";

import { createRetrievalContextBuilder } from "./builder.js";
import type { ContextPacketInput } from "./types.js";

const TIMESTAMP = "2026-05-28T10:00:00.000Z";

describe("createRetrievalContextBuilder", () => {
  it("builds a ContextPacket and preserves retrieval omitted diagnostics", async () => {
    const buildContext = createRetrievalContextBuilder({ maxMemories: 1 });
    const firstCandidate = createCandidate("memory-1", "chunk-1", 0.05);
    const duplicateCandidate = createCandidate("memory-1", "chunk-2", 0.04);

    const packet = await buildContext({
      candidates: [firstCandidate, duplicateCandidate],
      conflicts: [],
      diagnostics: {
        denseResultIds: ["chunk-1"],
        fusedResultIds: ["chunk-1", "chunk-2"],
        lexicalResultIds: ["chunk-2"],
        omitted: {
          duplicate: 2,
          lowScore: 1,
          stale: 0,
          unauthorized: 1,
        },
      },
      features: {
        codeSymbols: [],
        entities: [],
        exactTerms: [],
        exactnessScore: 0.2,
        intent: "conceptual_lookup",
        issueIds: [],
        projectHints: [],
        quotedTerms: [],
        semanticScore: 0.8,
      },
      query: "How should agents use team memory?",
      scope: {
        teamId: "team-1",
      },
    });

    expect(packet.memories).toHaveLength(1);
    expect(packet.omitted).toEqual({
      duplicate: 3,
      lowScore: 1,
      stale: 0,
      unauthorized: 1,
    });
  });
});

function createCandidate(
  memoryId: string,
  chunkId: string,
  rrfScore: number,
): ContextPacketInput["candidates"][number] {
  return {
    chunkId,
    memory: {
      body: "Agents should use approved memory through MCP tools.",
      confidence: "high",
      createdAt: TIMESTAMP,
      createdBy: "user-1",
      id: memoryId,
      status: "approved",
      summary: "Use approved memory through MCP tools.",
      tags: [],
      teamId: "team-1",
      title: "Use approved team memory",
      type: "decision",
      updatedAt: TIMESTAMP,
      visibility: "team",
    },
    relevantExcerpt: "Use approved memory through MCP tools.",
    retrievalSignals: {
      rrfScore,
    },
  };
}
