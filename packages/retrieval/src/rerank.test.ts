import { describe, expect, it } from "vitest";

import { createRuleBasedReranker, ruleBasedRerank } from "./rerank.js";
import type { HydratedRetrievalCandidate, Memory, QueryFeatures } from "./types.js";

const BASE_TIMESTAMP = "2026-05-20T09:00:00.000Z";

describe("ruleBasedRerank", () => {
  it("boosts approved high-confidence candidates with project, type, source, and entity matches", () => {
    const candidates = [
      createCandidate({
        chunkId: "chunk-general",
        memory: createMemory({
          body: "General agent memory guidance.",
          confidence: "medium",
          id: "memory-general",
          summary: "General memory guidance.",
          title: "General memory guidance",
          type: "project_fact",
        }),
        relevantExcerpt: "Agents can use shared memory carefully.",
        rrfScore: 0.5,
      }),
      createCandidate({
        chunkId: "chunk-specific",
        memory: createMemory({
          body: "Failure lesson: retrieve_memory failed because project_id AUTH-241 was missing from scope.",
          confidence: "high",
          id: "memory-specific",
          projectId: "AUTH",
          sourceArtifactId: "artifact-1",
          sourceSpan: "messages 12-13",
          summary: "retrieve_memory failed without project scope.",
          title: "AUTH retrieve_memory failure",
          type: "failure_lesson",
        }),
        relevantExcerpt: "retrieve_memory failed for project_id AUTH-241 when ACL scope was missing.",
        rrfScore: 0.35,
      }),
    ];

    const reranked = ruleBasedRerank("Why did retrieve_memory fail for AUTH-241?", candidates, createFeatures());

    expect(reranked.map((candidate) => candidate.chunkId)).toEqual(["chunk-specific", "chunk-general"]);
    expect(reranked[0]?.retrievalSignals.rerankScore).toBe(1.7);
    expect(reranked[1]?.retrievalSignals.rerankScore).toBe(0.7);
    expect(candidates[0]?.retrievalSignals.rerankScore).toBeUndefined();
  });

  it("penalizes deprecated candidates", () => {
    const [reranked] = ruleBasedRerank(
      "deprecated memory",
      [
        createCandidate({
          memory: createMemory({
            id: "memory-deprecated",
            status: "deprecated",
          }),
          rrfScore: 0.7,
        }),
      ],
      createFeatures({ desiredMemoryTypes: undefined, entities: [], projectHints: [] }),
    );

    expect(reranked?.retrievalSignals.rerankScore).toBe(0.1);
  });

  it("keeps original ordering when rerank scores tie", () => {
    const reranked = ruleBasedRerank(
      "tie query",
      [
        createCandidate({ chunkId: "chunk-a", memory: createMemory({ id: "memory-a" }), rrfScore: 0.3 }),
        createCandidate({ chunkId: "chunk-b", memory: createMemory({ id: "memory-b" }), rrfScore: 0.3 }),
      ],
      createFeatures({ entities: [], projectHints: [] }),
    );

    expect(reranked.map((candidate) => candidate.chunkId)).toEqual(["chunk-a", "chunk-b"]);
  });

  it("uses fused RRF as a secondary tie breaker", () => {
    const reranked = ruleBasedRerank(
      "decision query",
      [
        createCandidate({
          chunkId: "chunk-type-match",
          memory: createMemory({ id: "memory-type-match", type: "decision" }),
          rrfScore: 0.45,
        }),
        createCandidate({
          chunkId: "chunk-higher-rrf",
          memory: createMemory({ id: "memory-higher-rrf", type: "open_question" }),
          rrfScore: 0.6,
        }),
      ],
      createFeatures({ desiredMemoryTypes: ["decision"], entities: [], projectHints: [] }),
    );

    expect(reranked.map((candidate) => candidate.chunkId)).toEqual(["chunk-higher-rrf", "chunk-type-match"]);
  });

  it("is exposed through the candidate reranker interface", async () => {
    const reranker = createRuleBasedReranker();

    await expect(
      reranker.rerank(
        "procedure lookup",
        [
          createCandidate({
            memory: createMemory({ id: "memory-procedure", type: "procedure" }),
            rrfScore: 0.2,
          }),
        ],
        createFeatures({ desiredMemoryTypes: ["procedure"], entities: [], projectHints: [] }),
      ),
    ).resolves.toEqual([
      expect.objectContaining({
        retrievalSignals: expect.objectContaining({
          rerankScore: 0.55,
        }),
      }),
    ]);
  });
});

function createFeatures(overrides: Partial<QueryFeatures> = {}): QueryFeatures {
  return {
    codeSymbols: ["retrieve_memory", "project_id"],
    desiredMemoryTypes: ["failure_lesson", "procedure", "decision"],
    entities: ["retrieve_memory", "project_id", "AUTH-241"],
    exactTerms: ["retrieve_memory", "project_id", "AUTH-241"],
    exactnessScore: 0.9,
    intent: "debugging",
    issueIds: ["AUTH-241"],
    projectHints: ["AUTH"],
    quotedTerms: [],
    semanticScore: 0.4,
    ...overrides,
  };
}

function createCandidate(overrides: {
  chunkId?: string;
  memory?: Memory;
  relevantExcerpt?: string;
  rrfScore: number;
}): HydratedRetrievalCandidate {
  const memory = overrides.memory ?? createMemory({});

  return {
    chunkId: overrides.chunkId ?? "chunk-1",
    memory,
    relevantExcerpt: overrides.relevantExcerpt ?? "Relevant excerpt.",
    retrievalSignals: {
      rrfScore: overrides.rrfScore,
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
