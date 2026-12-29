import { describe, expect, it } from "vitest";
import { buildContextPacket, createRetrievalContextBuilder } from "./builder.js";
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

  it("drops lower-priority memories outside the token budget while preserving provenance", async () => {
    const buildContext = createRetrievalContextBuilder({
      customPromptHints: ["Keep memory provenance visible."],
      maxExcerptLength: 48,
      maxTokens: 70,
    });

    const packet = await buildContext({
      candidates: [
        createCandidate("memory-keep", "chunk-keep", 0.02, {
          relevantExcerpt: "Approved decisions should keep provenance in context packets.",
          sourceArtifactId: "artifact-keep",
          sourceSpan: "turn 3",
          title: "Context provenance",
          type: "decision",
        }),
        createCandidate("memory-drop", "chunk-drop", 0.5, {
          relevantExcerpt:
            "This lower-priority fact is intentionally long enough to be outside the tight packet budget.",
          title: "Budget candidate",
          type: "project_fact",
        }),
      ],
      conflicts: [],
      diagnostics: {
        denseResultIds: ["chunk-drop"],
        fusedResultIds: ["chunk-drop", "chunk-keep"],
        lexicalResultIds: ["chunk-keep"],
        omitted: {
          duplicate: 0,
          lowScore: 0,
          stale: 0,
          unauthorized: 0,
        },
      },
      features: {
        codeSymbols: [],
        entities: [],
        exactTerms: [],
        exactnessScore: 0.5,
        intent: "conceptual_lookup",
        issueIds: [],
        projectHints: [],
        quotedTerms: [],
        semanticScore: 0.5,
      },
      query: "How should context packets preserve provenance?",
      scope: {
        projectIds: ["project-1"],
        teamId: "team-1",
      },
    });

    expect(packet.memories).toEqual([
      expect.objectContaining({
        chunkId: "chunk-keep",
        memoryId: "memory-keep",
        source: {
          artifactId: "artifact-keep",
          sourceSpan: "turn 3",
        },
      }),
    ]);
    expect(packet.omitted).toEqual({
      duplicate: 0,
      lowScore: 1,
      stale: 0,
      unauthorized: 0,
    });
    expect(packet.promptHints).toContain("Keep memory provenance visible.");
  });
});

describe("buildContextPacket", () => {
  it("never packs draft or rejected memories and counts them as unauthorized", () => {
    const { packet } = buildContextPacket(
      {
        candidates: [
          createCandidate("memory-approved", "chunk-approved", 0.03),
          createCandidate("memory-draft", "chunk-draft", 0.9, { status: "draft" }),
          createCandidate("memory-rejected", "chunk-rejected", 0.8, { status: "rejected" }),
          createCandidate("memory-deprecated", "chunk-deprecated", 0.7, { status: "deprecated" }),
        ],
        query: "Which memory may agents see?",
        scope: { teamId: "team-1" },
      },
      { includeDeprecated: true },
    );

    expect(packet.memories.map((memory) => [memory.memoryId, memory.status])).toEqual([
      ["memory-deprecated", "deprecated"],
      ["memory-approved", "approved"],
    ]);
    expect(packet.omitted).toEqual({
      duplicate: 0,
      lowScore: 0,
      stale: 0,
      unauthorized: 2,
    });
  });
});

function createCandidate(
  memoryId: string,
  chunkId: string,
  rrfScore: number,
  overrides: {
    relevantExcerpt?: string;
    sourceArtifactId?: string;
    sourceSpan?: string;
    status?: ContextPacketInput["candidates"][number]["memory"]["status"];
    title?: string;
    type?: ContextPacketInput["candidates"][number]["memory"]["type"];
  } = {},
): ContextPacketInput["candidates"][number] {
  return {
    chunkId,
    memory: {
      body: "Agents should use approved memory through MCP tools.",
      confidence: "high",
      createdAt: TIMESTAMP,
      createdBy: "user-1",
      id: memoryId,
      status: overrides.status ?? "approved",
      summary: "Use approved memory through MCP tools.",
      sourceArtifactId: overrides.sourceArtifactId,
      sourceSpan: overrides.sourceSpan,
      tags: [],
      teamId: "team-1",
      title: overrides.title ?? "Use approved team memory",
      type: overrides.type ?? "decision",
      updatedAt: TIMESTAMP,
      visibility: "team",
    },
    relevantExcerpt: overrides.relevantExcerpt ?? "Use approved memory through MCP tools.",
    retrievalSignals: {
      rrfScore,
    },
  };
}
