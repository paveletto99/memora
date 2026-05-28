import { describe, expect, it } from "vitest";

import { createDeterministicEmbeddingProvider, embedTextDeterministically } from "./embeddings.js";

describe("createDeterministicEmbeddingProvider", () => {
  it("returns stable normalized embeddings for the same query", async () => {
    const provider = createDeterministicEmbeddingProvider({ dimensions: 16 });

    const firstEmbedding = await provider.embedQuery({
      embeddingModel: "deterministic-test",
      query: "retrieve approved team memory",
    });
    const secondEmbedding = await provider.embedQuery({
      embeddingModel: "deterministic-test",
      query: "retrieve approved team memory",
    });
    const differentEmbedding = embedTextDeterministically("store raw artifacts separately", { dimensions: 16 });

    expect([...firstEmbedding]).toEqual([...secondEmbedding]);
    expect([...firstEmbedding]).not.toEqual([...differentEmbedding]);
    expect(Math.hypot(...firstEmbedding)).toBeCloseTo(1, 5);
  });
});
