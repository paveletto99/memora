import { describe, expect, it, vi } from "@effect/vitest";
import { UnauthorizedError } from "@memora/core/domain";
import { Effect } from "effect";
import type { RetrievalStage } from "./errors.js";
import { createRankFusionEngine } from "./fusion.js";
import { createHybridMemorySearchService, MemorySearch, memorySearchLayer } from "./searchService.js";
import type {
  MemorySearchServiceDependencies,
  MemorySearchServiceOptions,
  QueryFeatures,
  SearchMemoriesRequest,
} from "./types.js";

const VALID_REQUEST: SearchMemoriesRequest = {
  limit: 3,
  query: "semantic retrieval trace",
  scope: { teamId: "team-1" },
};
const PORT_FAILURE = new Error("port failed");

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

  it("rejects with the port's own error when a port fails", async () => {
    const portFailure = new Error("no such table: memory_chunks_fts");
    const service = createHybridMemorySearchService(
      createDependencies({ lexicalRetriever: { searchLexically: () => Promise.reject(portFailure) } }),
    );

    await expect(service.searchMemories(VALID_REQUEST)).rejects.toBe(portFailure);
  });

  it("rejects with a port's core error as itself", async () => {
    const unauthorized = new UnauthorizedError({ message: "Caller is not authorized for team team-2." });
    const service = createHybridMemorySearchService(
      createDependencies({ lexicalRetriever: { searchLexically: () => Promise.reject(unauthorized) } }),
    );

    await expect(service.searchMemories(VALID_REQUEST)).rejects.toBe(unauthorized);
  });

  it("rejects an invalid request with a ValidationError carrying the previous message", async () => {
    const service = createHybridMemorySearchService(createDependencies());

    await expect(service.searchMemories({ ...VALID_REQUEST, limit: 0 })).rejects.toThrow(
      expect.objectContaining({ _tag: "ValidationError", message: "limit must be a positive integer." }),
    );
  });

  it("rejects a fused hit without memoryId with an InternalError carrying the previous message", async () => {
    const service = createHybridMemorySearchService(
      createDependencies({ fusionEngine: { fuse: () => [{ id: "chunk-a", score: 0.1 }] } }),
    );

    await expect(service.searchMemories(VALID_REQUEST)).rejects.toThrow(
      expect.objectContaining({
        _tag: "InternalError",
        message: "Fused search hit must include memoryId before memory search results can be returned.",
      }),
    );
  });
});

describe("MemorySearch", () => {
  it.effect("returns fused, ranked results from the layer built over the ports", () =>
    Effect.gen(function* () {
      const results = yield* search(createDependencies(), { ...VALID_REQUEST, limit: 2 }, { rrfK: 10 });

      expect(results).toEqual([
        { chunkId: "chunk-b", memoryId: "memory-b", rank: 1, score: 2 / 12 + 1 / 11, source: "hybrid" },
        { chunkId: "chunk-a", memoryId: "memory-a", rank: 2, score: 2 / 11, source: "lexical" },
      ]);
    }),
  );

  // Sequential stages would never resolve: lexical retrieval waits for dense retrieval to start.
  it.effect(
    "runs lexical and dense retrieval concurrently",
    () =>
      Effect.gen(function* () {
        let markDenseStarted: (() => void) | undefined;
        const denseStarted = new Promise<void>((resolve) => {
          markDenseStarted = resolve;
        });
        const dependencies = createDependencies({
          denseRetriever: {
            searchDensely: async () => {
              markDenseStarted?.();
              return [{ chunkId: "chunk-b", memoryId: "memory-b", rank: 1, score: 0.92 }];
            },
          },
          lexicalRetriever: {
            searchLexically: async () => {
              await denseStarted;
              return [{ chunkId: "chunk-a", memoryId: "memory-a", rank: 1, score: -2.1 }];
            },
          },
        });

        const results = yield* search(dependencies, VALID_REQUEST);

        expect(results.map((result) => result.chunkId)).toEqual(["chunk-a", "chunk-b"]);
      }),
    2000,
  );

  it.effect.each<{ message: string; request: SearchMemoriesRequest }>([
    { message: "query must be a non-empty string.", request: { ...VALID_REQUEST, query: "   " } },
    { message: "scope.teamId must be a non-empty string.", request: { ...VALID_REQUEST, scope: { teamId: "" } } },
    { message: "limit must be a positive integer.", request: { ...VALID_REQUEST, limit: 0 } },
    { message: "limit must be a positive integer.", request: { ...VALID_REQUEST, limit: 2.5 } },
    {
      message: "scope.projectIds must be a non-empty string.",
      request: { ...VALID_REQUEST, scope: { projectIds: ["project-1", " "], teamId: "team-1" } },
    },
    {
      message: "scope.userId must be a non-empty string.",
      request: { ...VALID_REQUEST, scope: { teamId: "team-1", userId: " " } },
    },
    { message: "updatedAfter must be a non-empty string.", request: { ...VALID_REQUEST, updatedAfter: " " } },
  ])("fails with ValidationError before calling a port: $message", ({ message, request }) =>
    Effect.gen(function* () {
      const dependencies = createDependencies();

      const error = yield* Effect.flip(search(dependencies, request));

      expect(error).toMatchObject({ _tag: "ValidationError", message });
      expect(dependencies.queryAnalyzer.analyzeQuery).not.toHaveBeenCalled();
      expect(dependencies.lexicalRetriever.searchLexically).not.toHaveBeenCalled();
    }),
  );

  it.effect.each<{ dependencies: Partial<MemorySearchServiceDependencies>; stage: RetrievalStage }>([
    { dependencies: { queryAnalyzer: { analyzeQuery: throwPortFailure } }, stage: "query_analysis" },
    { dependencies: { weightChooser: { chooseWeights: throwPortFailure } }, stage: "weighting" },
    { dependencies: { lexicalRetriever: { searchLexically: () => Promise.reject(PORT_FAILURE) } }, stage: "lexical" },
    { dependencies: { denseRetriever: { searchDensely: () => Promise.reject(PORT_FAILURE) } }, stage: "dense" },
    { dependencies: { fusionEngine: { fuse: throwPortFailure } }, stage: "fusion" },
  ])("fails with RetrievalError at the $stage stage when its port fails", ({ dependencies, stage }) =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(search(createDependencies(dependencies), VALID_REQUEST));

      expect(error).toMatchObject({ _tag: "RetrievalError", message: `Retrieval stage ${stage} failed.`, stage });
      expect(error.cause).toBe(PORT_FAILURE);
    }),
  );

  it.effect("fails with a port's core error as itself instead of wrapping it in RetrievalError", () =>
    Effect.gen(function* () {
      const unauthorized = new UnauthorizedError({ message: "Caller is not authorized for team team-2." });
      const error = yield* Effect.flip(
        search(
          createDependencies({ denseRetriever: { searchDensely: () => Promise.reject(unauthorized) } }),
          VALID_REQUEST,
        ),
      );

      expect(error).toBe(unauthorized);
    }),
  );

  it.effect("fails at the fusion stage when a fused hit has no memoryId", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(
        search(createDependencies({ fusionEngine: { fuse: () => [{ id: "chunk-a", score: 0.1 }] } }), VALID_REQUEST),
      );

      expect(error).toMatchObject({ _tag: "RetrievalError", stage: "fusion" });
      expect(error.cause).toMatchObject({
        _tag: "InternalError",
        message: "Fused search hit must include memoryId before memory search results can be returned.",
      });
    }),
  );
});

function throwPortFailure(): never {
  throw PORT_FAILURE;
}

function search(
  dependencies: MemorySearchServiceDependencies,
  input: SearchMemoriesRequest,
  options?: MemorySearchServiceOptions,
) {
  return Effect.gen(function* () {
    const memorySearch = yield* MemorySearch;

    return yield* memorySearch.searchMemories(input);
  }).pipe(Effect.provide(memorySearchLayer(dependencies, options)));
}

function createDependencies(overrides: Partial<MemorySearchServiceDependencies> = {}): MemorySearchServiceDependencies {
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
    ...overrides,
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
