import { describe, expect, it } from "vitest";

import { chooseRetrievalWeights, createRankFusionEngine, createRetrievalWeightChooser, weightedRRF } from "./fusion.js";
import type { QueryFeatures } from "./types.js";

describe("weightedRRF", () => {
  it("combines lexical and dense ranks without using raw retrieval scores", () => {
    const fused = weightedRRF(
      [
        {
          items: [
            { chunkId: "chunk-a", id: "chunk-a", memoryId: "memory-a", score: -1.8 },
            { chunkId: "chunk-b", id: "chunk-b", memoryId: "memory-b", score: -1.6 },
          ],
          name: "lexical",
          weight: 2,
        },
        {
          items: [
            { chunkId: "chunk-b", id: "chunk-b", memoryId: "memory-b", score: 0.92 },
            { chunkId: "chunk-c", id: "chunk-c", memoryId: "memory-c", score: 0.83 },
          ],
          name: "dense",
          weight: 1,
        },
      ],
      10,
    );

    expect(fused).toHaveLength(3);
    expect(fused[0]).toMatchObject({
      chunkId: "chunk-b",
      denseRank: 1,
      denseScore: 0.92,
      id: "chunk-b",
      lexicalRank: 2,
      lexicalScore: -1.6,
      memoryId: "memory-b",
    });
    expect(fused[0]?.score).toBeCloseTo(2 / 12 + 1 / 11, 8);
    expect(fused.map((hit) => hit.id)).toEqual(["chunk-b", "chunk-a", "chunk-c"]);
  });

  it("counts duplicate items in the same ranked list only once", () => {
    const fused = weightedRRF(
      [
        {
          items: [{ id: "chunk-a" }, { id: "chunk-a" }, { id: "chunk-b" }],
          name: "lexical",
          weight: 1,
        },
      ],
      10,
    );

    expect(fused).toEqual([
      {
        chunkId: undefined,
        denseRank: undefined,
        denseScore: undefined,
        id: "chunk-a",
        lexicalRank: 1,
        lexicalScore: undefined,
        memoryId: undefined,
        score: 1 / 11,
      },
      {
        chunkId: undefined,
        denseRank: undefined,
        denseScore: undefined,
        id: "chunk-b",
        lexicalRank: 3,
        lexicalScore: undefined,
        memoryId: undefined,
        score: 1 / 13,
      },
    ]);
  });

  it("is exposed through the rank fusion engine", () => {
    const engine = createRankFusionEngine();

    expect(
      engine.fuse(
        [
          {
            items: [{ id: "chunk-a" }],
            name: "dense",
            weight: 1,
          },
        ],
        { k: 10 },
      ),
    ).toEqual([
      {
        chunkId: undefined,
        denseRank: 1,
        denseScore: undefined,
        id: "chunk-a",
        lexicalRank: undefined,
        lexicalScore: undefined,
        memoryId: undefined,
        score: 1 / 11,
      },
    ]);
  });
});

describe("chooseRetrievalWeights", () => {
  it("uses documented base weights and boosts exact lexical lookups", () => {
    const weights = chooseRetrievalWeights(createFeatures({ exactnessScore: 0.9, intent: "exact_lookup" }));

    expect(weights).toEqual({
      dense: 0.8,
      lexical: 1.9,
    });
  });

  it("boosts dense retrieval for strongly semantic conceptual queries", () => {
    const chooser = createRetrievalWeightChooser();

    expect(chooser.chooseWeights(createFeatures({ intent: "conceptual_lookup", semanticScore: 0.9 }))).toEqual({
      dense: 1.7,
      lexical: 0.9,
    });
  });

  it("keeps balanced base weights for conflict checks without score boosts", () => {
    expect(chooseRetrievalWeights(createFeatures({ intent: "conflict_check" }))).toEqual({
      dense: 1.2,
      lexical: 1.2,
    });
  });
});

function createFeatures(overrides: Partial<QueryFeatures> = {}): QueryFeatures {
  return {
    codeSymbols: [],
    entities: [],
    exactTerms: [],
    exactnessScore: 0.4,
    intent: "conceptual_lookup",
    issueIds: [],
    projectHints: [],
    quotedTerms: [],
    semanticScore: 0.4,
    ...overrides,
  };
}
