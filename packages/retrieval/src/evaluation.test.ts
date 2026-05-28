import { describe, expect, it } from "vitest";

import { calculateDuplicateRate, evaluateRetrievalRanking } from "./evaluation.js";

describe("evaluateRetrievalRanking", () => {
  it("computes standard ranking metrics at k", () => {
    const metrics = evaluateRetrievalRanking(
      [{ id: "memory-a" }, { id: "memory-b" }, { id: "memory-c" }, { id: "memory-b" }],
      { k: 3, relevantIds: ["memory-b", "memory-c", "memory-d"] },
    );

    expect(metrics).toEqual({
      duplicateRate: 0.25,
      meanReciprocalRank: 0.5,
      ndcgAtK: 0.693426,
      precisionAtK: 0.666667,
      recallAtK: 0.666667,
    });
  });

  it("returns zero duplicate rate for empty results", () => {
    expect(calculateDuplicateRate([])).toBe(0);
  });
});
