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

  it("scores a golden retrieval fixture with duplicates and late relevant results", () => {
    const fixture = {
      query: "How do agents access approved memory with traceability?",
      relevantIds: ["memory-mcp-access", "memory-trace-audit"],
      results: [
        { id: "memory-mcp-access" },
        { id: "memory-graphql-admin" },
        { id: "memory-trace-audit" },
        { id: "memory-mcp-access" },
      ],
    };

    expect(evaluateRetrievalRanking(fixture.results, { k: 3, relevantIds: fixture.relevantIds })).toEqual({
      duplicateRate: 0.25,
      meanReciprocalRank: 1,
      ndcgAtK: 0.919721,
      precisionAtK: 0.666667,
      recallAtK: 1,
    });
  });
});
