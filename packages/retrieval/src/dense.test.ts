import { describe, expect, it } from "vitest";
import { createDenseRetriever } from "./dense.js";
import type { DenseEmbedding, DenseEmbeddingRequest, DenseMemoryChunkVectorSearchOptions } from "./types.js";

describe("createDenseRetriever", () => {
  it("embeds the query, delegates scoped vector search, and ranks lower distances first", async () => {
    const embeddingCalls: Array<DenseEmbeddingRequest> = [];
    const searchCalls: Array<{
      embedding: DenseEmbedding;
      options: DenseMemoryChunkVectorSearchOptions;
    }> = [];
    const retriever = createDenseRetriever(
      {
        searchMemoryChunksVector(queryEmbedding, options) {
          searchCalls.push({ embedding: queryEmbedding, options });

          return [
            { chunkId: "chunk-far", distance: 1.5, memoryId: "memory-2" },
            { chunkId: "chunk-near", distance: 0.25, memoryId: "memory-1" },
          ];
        },
      },
      {
        embedQuery(input) {
          embeddingCalls.push(input);
          return [0.1, 0.2, 0.3];
        },
      },
    );

    const hits = await retriever.searchDensely({
      embeddingModel: "text-embedding-3-small",
      includeDeprecated: true,
      limit: 2,
      memoryTypes: ["decision"],
      query: "How should agents use shared memory safely?",
      scope: {
        projectIds: ["context-engine"],
        teamId: "team-1",
      },
      updatedAfter: "2026-05-01T00:00:00.000Z",
    });

    expect(embeddingCalls).toEqual([
      {
        embeddingModel: "text-embedding-3-small",
        query: "How should agents use shared memory safely?",
      },
    ]);
    expect(searchCalls).toEqual([
      {
        embedding: [0.1, 0.2, 0.3],
        options: {
          embeddingModel: "text-embedding-3-small",
          limit: 2,
          memoryStatuses: ["approved", "deprecated"],
          memoryTypes: ["decision"],
          projectIds: ["context-engine"],
          teamId: "team-1",
          updatedAfter: "2026-05-01T00:00:00.000Z",
        },
      },
    ]);
    expect(hits).toEqual([
      {
        chunkId: "chunk-near",
        distance: 0.25,
        memoryId: "memory-1",
        rank: 1,
        score: 0.8,
      },
      {
        chunkId: "chunk-far",
        distance: 1.5,
        memoryId: "memory-2",
        rank: 2,
        score: 0.4,
      },
    ]);
  });

  it("uses the default embedding model and approved memory by default", async () => {
    let observedEmbeddingRequest: DenseEmbeddingRequest | undefined;
    let observedSearchOptions: DenseMemoryChunkVectorSearchOptions | undefined;
    const retriever = createDenseRetriever(
      {
        searchMemoryChunksVector(_queryEmbedding, options) {
          observedSearchOptions = options;
          return [];
        },
      },
      {
        embedQuery(input) {
          observedEmbeddingRequest = input;
          return new Float32Array([0.4, 0.6]);
        },
      },
    );

    await retriever.searchDensely({
      limit: 10,
      query: "shared knowledge isolation",
      scope: {
        teamId: "team-1",
      },
    });

    expect(observedEmbeddingRequest).toEqual({
      embeddingModel: "text-embedding-3-small",
      query: "shared knowledge isolation",
    });
    expect(observedSearchOptions?.memoryStatuses).toEqual(["approved"]);
    expect(observedSearchOptions?.embeddingModel).toBe("text-embedding-3-small");
  });

  it("uses repository scores directly when a vector backend returns similarity scores", async () => {
    const retriever = createDenseRetriever(
      {
        searchMemoryChunksVector() {
          return [
            { chunkId: "chunk-low", memoryId: "memory-1", score: 0.2 },
            { chunkId: "chunk-high", memoryId: "memory-2", score: 0.9 },
          ];
        },
      },
      {
        embedQuery() {
          return [1, 2, 3];
        },
      },
    );

    await expect(
      retriever.searchDensely({
        limit: 2,
        query: "semantic lookup",
        scope: { teamId: "team-1" },
      }),
    ).resolves.toEqual([
      {
        chunkId: "chunk-high",
        distance: undefined,
        memoryId: "memory-2",
        rank: 1,
        score: 0.9,
      },
      {
        chunkId: "chunk-low",
        distance: undefined,
        memoryId: "memory-1",
        rank: 2,
        score: 0.2,
      },
    ]);
  });
});
