import { describe, expect, it, vi } from "vitest";

import { createRankFusionEngine } from "./fusion.js";
import { createHybridMemorySearchService } from "./searchService.js";
import type { MemorySearchServiceDependencies, QueryFeatures } from "./types.js";

describe("createHybridMemorySearchService", () => {
  it("combines lexical and dense search with weighted RRF", async () => {
    const dependencies = createDependencies();
    const service = createHybridMemorySearchService(dependencies, { rrfK: 10 });

    const results = await service.searchMemories({
      limit: 3,
      query: "semantic retrieval trace",
      scope: {
        projectIds: ["project-1"],
        teamId: "team-1",
        userId: "user-1",
      },
    });

    expect(dependencies.lexicalRetriever.searchLexically).toHaveBeenCalledWith(
      expect.objectContaining({
        includeDeprecated: false,
        query: "semantic retrieval trace",
        scope: {
          projectIds: ["project-1"],
          teamId: "team-1",
          userId: "user-1",
        },
      }),
    );
    expect(dependencies.denseRetriever.searchDensely).toHaveBeenCalledWith(
      expect.objectContaining({
        includeDeprecated: false,
        query: "semantic retrieval trace",
      }),
    );
    expect(results).toEqual([
      {
        chunkId: "chunk-b",
        memoryId: "memory-b",
        rank: 1,
        score: 2 / 12 + 1 / 11,
        source: "hybrid",
      },
      {
        chunkId: "chunk-a",
        memoryId: "memory-a",
        rank: 2,
        score: 2 / 11,
        source: "lexical",
      },
      {
        chunkId: "chunk-c",
        memoryId: "memory-c",
        rank: 3,
        score: 1 / 12,
        source: "dense",
      },
    ]);
  });

  it("does not search unindexed draft or rejected memory statuses", async () => {
    const dependencies = createDependencies();
    const service = createHybridMemorySearchService(dependencies);

    await expect(
      service.searchMemories({
        limit: 5,
        query: "draft review queue",
        scope: { teamId: "team-1" },
        status: "draft",
      }),
    ).resolves.toEqual([]);

    expect(dependencies.lexicalRetriever.searchLexically).not.toHaveBeenCalled();
    expect(dependencies.denseRetriever.searchDensely).not.toHaveBeenCalled();
  });
});

function createDependencies(): MemorySearchServiceDependencies {
  return {
    denseRetriever: {
      searchDensely: vi.fn(async () => [
        { chunkId: "chunk-b", memoryId: "memory-b", rank: 1, score: 0.92 },
        { chunkId: "chunk-c", memoryId: "memory-c", rank: 2, score: 0.83 },
      ]),
    },
    fusionEngine: createRankFusionEngine(),
    lexicalRetriever: {
      searchLexically: vi.fn(async () => [
        { chunkId: "chunk-a", memoryId: "memory-a", rank: 1, score: -2.1 },
        { chunkId: "chunk-b", memoryId: "memory-b", rank: 2, score: -1.5 },
      ]),
    },
    queryAnalyzer: {
      analyzeQuery: vi.fn((): QueryFeatures => createFeatures()),
    },
    weightChooser: {
      chooseWeights: vi.fn(() => ({ dense: 1, lexical: 2 })),
    },
  };
}

function createFeatures(): QueryFeatures {
  return {
    codeSymbols: [],
    entities: [],
    exactTerms: [],
    exactnessScore: 0.4,
    intent: "conceptual_lookup",
    issueIds: [],
    projectHints: [],
    quotedTerms: [],
    semanticScore: 0.8,
  };
}
