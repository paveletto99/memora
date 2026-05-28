import { describe, expect, it } from "vitest";

import { createRetrievalDiagnostics } from "./diagnostics.js";

describe("createRetrievalDiagnostics", () => {
  it("captures retrieval stage ids and omitted counts", () => {
    const diagnostics = createRetrievalDiagnostics({
      denseResults: [{ chunkId: "chunk-b", memoryId: "memory-b", rank: 1, score: 0.9 }],
      fusedResults: [
        { id: "chunk-a", score: 0.04 },
        { id: "chunk-b", score: 0.03 },
      ],
      lexicalResults: [{ chunkId: "chunk-a", memoryId: "memory-a", rank: 1, score: -2.1 }],
      omitted: { duplicate: 2 },
    });

    expect(diagnostics).toEqual({
      denseResultIds: ["chunk-b"],
      fusedResultIds: ["chunk-a", "chunk-b"],
      lexicalResultIds: ["chunk-a"],
      omitted: {
        duplicate: 2,
        lowScore: 0,
        stale: 0,
        unauthorized: 0,
      },
    });
  });
});
