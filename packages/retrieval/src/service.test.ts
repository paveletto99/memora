import { describe, expect, it } from "@effect/vitest";
import { NotFoundError, ValidationError } from "@memora/core/domain";
import { Effect } from "effect";
import { RETRIEVAL_STAGES } from "./errors.js";
import type { RetrievalStage } from "./errors.js";
import { createMemoryRetrievalService, MemoryRetrieval, memoryRetrievalLayer } from "./service.js";
import type {
  ContextPacket,
  HydratedRetrievalCandidate,
  Memory,
  MemoryRetrievalServiceDependencies,
  QueryFeatures,
  RankedList,
  RetrievalContextBuilderInput,
  RetrievalRequest,
  RetrievalTraceRecorderInput,
} from "./types.js";

const BASE_TIMESTAMP = "2026-05-20T09:00:00.000Z";
const VALID_REQUEST: RetrievalRequest = {
  projectIds: ["AUTH"],
  query: "Why did retrieve_memory fail for AUTH-241?",
  teamId: "team-1",
  userId: "user-1",
};
const PORT_FAILURE = new Error("port failed");

describe("createMemoryRetrievalService", () => {
  it("orchestrates hybrid retrieval through context building", async () => {
    const contextBuilderInputs: Array<RetrievalContextBuilderInput> = [];
    let fusedRankedLists: ReadonlyArray<RankedList> = [];
    const traceRecords: Array<{ diagnostics: { fusedResultIds: Array<string>; lexicalResultIds: Array<string> } }> = [];

    const candidate = createCandidate("chunk-a", "memory-a", 0.04);
    const dependencies: MemoryRetrievalServiceDependencies = {
      conflictDetector: {
        detectConflicts() {
          return [
            {
              conflictType: "ambiguous_guidance",
              explanation: "Example conflict.",
              id: "conflict-1",
              memoryAId: "memory-a",
              memoryBId: "memory-b",
              severity: "low",
            },
          ];
        },
      },
      contextBuilder(input) {
        contextBuilderInputs.push(input);

        return {
          conflicts: [...input.conflicts],
          memories: [],
          omitted: input.diagnostics.omitted,
          promptHints: [],
          query: input.query,
          scope: {
            projectIds: input.scope.projectIds,
            teamId: input.scope.teamId,
          },
        } satisfies ContextPacket;
      },
      deduper: {
        dedupeByMemory(candidates) {
          return candidates.slice(0, 1);
        },
      },
      denseRetriever: {
        async searchDensely(input) {
          expect(input.includeDeprecated).toBe(true);
          expect(input.memoryTypes).toEqual(["decision"]);
          expect(input.scope).toEqual({ projectIds: ["AUTH"], teamId: "team-1", userId: undefined });

          return [{ chunkId: "chunk-b", memoryId: "memory-b", rank: 1, score: 0.9 }];
        },
      },
      fusionEngine: {
        fuse(rankedLists) {
          fusedRankedLists = rankedLists;

          return [
            { chunkId: "chunk-a", denseRank: 2, id: "chunk-a", lexicalRank: 1, memoryId: "memory-a", score: 0.04 },
          ];
        },
      },
      hydrator: {
        async hydrateCandidates() {
          return [candidate, createCandidate("chunk-a-duplicate", "memory-a", 0.03)];
        },
      },
      lexicalRetriever: {
        async searchLexically(input) {
          expect(input.limit).toBe(10);
          expect(input.updatedAfter).toBe("2026-05-01T00:00:00.000Z");

          return [{ chunkId: "chunk-a", memoryId: "memory-a", rank: 1, score: -2.1 }];
        },
      },
      queryAnalyzer: {
        analyzeQuery() {
          return {
            codeSymbols: ["retrieve_memory"],
            desiredMemoryTypes: ["decision"],
            entities: ["AUTH-241"],
            exactTerms: ["AUTH-241"],
            exactnessScore: 0.9,
            intent: "debugging",
            issueIds: ["AUTH-241"],
            projectHints: ["AUTH"],
            quotedTerms: [],
            semanticScore: 0.2,
          };
        },
      },
      reranker: {
        async rerank(_query, candidates) {
          return candidates;
        },
      },
      weightChooser: {
        chooseWeights() {
          return { dense: 1, lexical: 2 };
        },
      },
      traceRecorder: {
        recordRetrievalTrace(input) {
          traceRecords.push(input);
        },
      },
    };

    const service = createMemoryRetrievalService(dependencies, { denseLimit: 11, hydrationLimit: 5, lexicalLimit: 10 });

    const result = await service.retrieveMemory({
      freshness: { includeDeprecated: true, updatedAfter: "2026-05-01T00:00:00.000Z" },
      maxItems: 1,
      memoryTypes: ["decision"],
      projectIds: ["AUTH"],
      query: "Why did retrieve_memory fail for AUTH-241?",
      teamId: "team-1",
    });

    expect(fusedRankedLists).toEqual([
      { items: [{ chunkId: "chunk-a", id: "chunk-a", memoryId: "memory-a", score: -2.1 }], name: "lexical", weight: 2 },
      { items: [{ chunkId: "chunk-b", id: "chunk-b", memoryId: "memory-b", score: 0.9 }], name: "dense", weight: 1 },
    ]);
    expect(contextBuilderInputs[0]?.candidates.map((inputCandidate) => inputCandidate.chunkId)).toEqual(["chunk-a"]);
    expect(contextBuilderInputs[0]?.includeDeprecated).toBe(true);
    expect(traceRecords[0]?.diagnostics).toMatchObject({
      fusedResultIds: ["chunk-a"],
      lexicalResultIds: ["chunk-a"],
    });
    expect(result).toEqual(
      expect.objectContaining({
        conflicts: [expect.objectContaining({ id: "conflict-1" })],
        omitted: expect.objectContaining({ duplicate: 1 }),
        query: "Why did retrieve_memory fail for AUTH-241?",
      }),
    );
  });

  it("rejects with the port's own error, keeping the fields callers inspect", async () => {
    const portFailure = Object.assign(new Error("freshness.updatedAfter must be a valid ISO timestamp."), {
      code: "ValidationError",
    });
    const service = createMemoryRetrievalService(
      createDependencies({
        candidateFilter: {
          filterCandidates() {
            throw portFailure;
          },
        },
      }),
    );

    await expect(service.retrieveMemory(VALID_REQUEST)).rejects.toBe(portFailure);
  });

  it("rejects with a port's core error as itself", async () => {
    const invalidScope = new ValidationError({ message: "projectIds must not be empty." });
    const service = createMemoryRetrievalService(
      createDependencies({
        candidateFilter: {
          filterCandidates() {
            throw invalidScope;
          },
        },
      }),
    );

    await expect(service.retrieveMemory(VALID_REQUEST)).rejects.toBe(invalidScope);
  });

  it("rejects an invalid request with a ValidationError carrying the previous message", async () => {
    const service = createMemoryRetrievalService(createDependencies());

    await expect(service.retrieveMemory({ ...VALID_REQUEST, teamId: " " })).rejects.toThrow(
      expect.objectContaining({ _tag: "ValidationError", message: "teamId must be a non-empty string." }),
    );
  });
});

const STAGE_FAILURES: ReadonlyArray<{
  dependencies: Partial<MemoryRetrievalServiceDependencies>;
  stage: RetrievalStage;
}> = [
  { dependencies: { queryAnalyzer: { analyzeQuery: throwPortFailure } }, stage: "query_analysis" },
  { dependencies: { weightChooser: { chooseWeights: throwPortFailure } }, stage: "weighting" },
  { dependencies: { lexicalRetriever: { searchLexically: rejectWithPortFailure } }, stage: "lexical" },
  { dependencies: { denseRetriever: { searchDensely: rejectWithPortFailure } }, stage: "dense" },
  { dependencies: { fusionEngine: { fuse: throwPortFailure } }, stage: "fusion" },
  { dependencies: { hydrator: { hydrateCandidates: rejectWithPortFailure } }, stage: "hydration" },
  { dependencies: { candidateFilter: { filterCandidates: throwPortFailure } }, stage: "filtering" },
  { dependencies: { reranker: { rerank: rejectWithPortFailure } }, stage: "reranking" },
  { dependencies: { deduper: { dedupeByMemory: throwPortFailure } }, stage: "dedupe" },
  { dependencies: { conflictDetector: { detectConflicts: throwPortFailure } }, stage: "conflicts" },
  { dependencies: { contextBuilder: throwPortFailure }, stage: "context_building" },
  { dependencies: { traceRecorder: { recordRetrievalTrace: rejectWithPortFailure } }, stage: "trace_recording" },
];

describe("MemoryRetrieval", () => {
  it.effect("runs the stages in pipeline order and records the trace of the built packet", () =>
    Effect.gen(function* () {
      const calls: Array<RetrievalStage> = [];
      const traces: Array<RetrievalTraceRecorderInput> = [];
      const dependencies = createDependencies(
        {
          traceRecorder: {
            recordRetrievalTrace(input) {
              calls.push("trace_recording");
              traces.push(input);
            },
          },
        },
        calls,
      );

      const packet = yield* retrieve(dependencies, VALID_REQUEST);

      expect(calls.slice(0, 2)).toEqual(["query_analysis", "weighting"]);
      expect(calls.slice(2, 4)).toEqual(expect.arrayContaining(["lexical", "dense"]));
      expect(calls.slice(4)).toEqual([
        "fusion",
        "hydration",
        "filtering",
        "reranking",
        "dedupe",
        "conflicts",
        "context_building",
        "trace_recording",
      ]);
      expect(packet).toEqual({
        conflicts: [],
        memories: [],
        omitted: { duplicate: 1, lowScore: 0, stale: 1, unauthorized: 0 },
        promptHints: [],
        query: VALID_REQUEST.query,
        scope: { projectIds: ["AUTH"], teamId: "team-1" },
      });
      expect(traces).toEqual([
        expect.objectContaining({
          diagnostics: expect.objectContaining({ fusedResultIds: ["chunk-a"] }),
          result: packet,
          scope: { projectIds: ["AUTH"], teamId: "team-1", userId: "user-1" },
          weights: { dense: 1, lexical: 2 },
        }),
      ]);
    }),
  );

  it.effect("skips filtering and trace recording when those ports are not configured", () =>
    Effect.gen(function* () {
      const calls: Array<RetrievalStage> = [];
      const dependencies = createDependencies({ candidateFilter: undefined, traceRecorder: undefined }, calls);

      const packet = yield* retrieve(dependencies, VALID_REQUEST);

      expect(calls).not.toContain("filtering");
      expect(calls).not.toContain("trace_recording");
      expect(packet.omitted).toEqual({ duplicate: 1, lowScore: 0, stale: 0, unauthorized: 0 });
    }),
  );

  it.effect.each<{ message: string; name: string; request: RetrievalRequest }>([
    { message: "query must be a non-empty string.", name: "a blank query", request: { ...VALID_REQUEST, query: " " } },
    { message: "teamId must be a non-empty string.", name: "an empty teamId", request: { query: "q", teamId: "" } },
    {
      message: "teamId must be a non-empty string.",
      name: "a blank scope.teamId over a valid teamId",
      request: { query: "q", scope: { teamId: " " }, teamId: "team-1" },
    },
    {
      message: "projectIds must be a non-empty string.",
      name: "a blank project id",
      request: { ...VALID_REQUEST, projectIds: ["AUTH", ""] },
    },
    {
      message: "userId must be a non-empty string.",
      name: "a blank userId",
      request: { ...VALID_REQUEST, userId: " " },
    },
  ])("fails with ValidationError before calling a port for $name", ({ message, request }) =>
    Effect.gen(function* () {
      const calls: Array<RetrievalStage> = [];

      const error = yield* Effect.flip(retrieve(createDependencies({}, calls), request));

      expect(error).toMatchObject({ _tag: "ValidationError", message });
      expect(calls).toEqual([]);
    }),
  );

  it.effect.each(STAGE_FAILURES)(
    "fails with RetrievalError at the $stage stage when its port fails",
    ({ dependencies, stage }) =>
      Effect.gen(function* () {
        const error = yield* Effect.flip(retrieve(createDependencies(dependencies), VALID_REQUEST));

        expect(error).toMatchObject({ _tag: "RetrievalError", message: `Retrieval stage ${stage} failed.`, stage });
        expect(error.cause).toBe(PORT_FAILURE);
      }),
  );

  it.effect("fails with a port's core error as itself instead of wrapping it in RetrievalError", () =>
    Effect.gen(function* () {
      const notFound = new NotFoundError({ message: "Memory memory-1 was not found." });
      const error = yield* Effect.flip(
        retrieve(
          createDependencies({ hydrator: { hydrateCandidates: () => Promise.reject(notFound) } }),
          VALID_REQUEST,
        ),
      );

      expect(error).toBe(notFound);
    }),
  );

  it("has a port failure case for every pipeline stage", () => {
    const pipelineStages = RETRIEVAL_STAGES.filter((stage) => stage !== "embedding");

    expect(STAGE_FAILURES.map((failure) => failure.stage)).toEqual(pipelineStages);
  });
});

function retrieve(dependencies: MemoryRetrievalServiceDependencies, input: RetrievalRequest) {
  return Effect.gen(function* () {
    const memoryRetrieval = yield* MemoryRetrieval;

    return yield* memoryRetrieval.retrieveMemory(input);
  }).pipe(Effect.provide(memoryRetrievalLayer(dependencies)));
}

function throwPortFailure(): never {
  throw PORT_FAILURE;
}

function rejectWithPortFailure(): Promise<never> {
  return Promise.reject(PORT_FAILURE);
}

// In-memory ports that log each stage they run. The hydrator returns two chunks of one memory, the
// deduper keeps the first, and the filter reports one stale omission.
function createDependencies(
  overrides: Partial<MemoryRetrievalServiceDependencies> = {},
  calls: Array<RetrievalStage> = [],
): MemoryRetrievalServiceDependencies {
  return {
    candidateFilter: {
      filterCandidates(candidates) {
        calls.push("filtering");
        return { candidates, omitted: { stale: 1 } };
      },
    },
    conflictDetector: {
      detectConflicts() {
        calls.push("conflicts");
        return [];
      },
    },
    contextBuilder(input) {
      calls.push("context_building");
      return {
        conflicts: [...input.conflicts],
        memories: [],
        omitted: input.diagnostics.omitted,
        promptHints: [],
        query: input.query,
        scope: { projectIds: input.scope.projectIds, teamId: input.scope.teamId },
      };
    },
    deduper: {
      dedupeByMemory(candidates) {
        calls.push("dedupe");
        return candidates.slice(0, 1);
      },
    },
    denseRetriever: {
      async searchDensely() {
        calls.push("dense");
        return [{ chunkId: "chunk-b", memoryId: "memory-b", rank: 1, score: 0.9 }];
      },
    },
    fusionEngine: {
      fuse() {
        calls.push("fusion");
        return [{ chunkId: "chunk-a", id: "chunk-a", lexicalRank: 1, memoryId: "memory-a", score: 0.04 }];
      },
    },
    hydrator: {
      async hydrateCandidates() {
        calls.push("hydration");
        return [createCandidate("chunk-a", "memory-a", 0.04), createCandidate("chunk-a-2", "memory-a", 0.03)];
      },
    },
    lexicalRetriever: {
      async searchLexically() {
        calls.push("lexical");
        return [{ chunkId: "chunk-a", memoryId: "memory-a", rank: 1, score: -2.1 }];
      },
    },
    queryAnalyzer: {
      analyzeQuery() {
        calls.push("query_analysis");
        return createFeatures();
      },
    },
    reranker: {
      async rerank(_query, candidates) {
        calls.push("reranking");
        return candidates;
      },
    },
    traceRecorder: {
      recordRetrievalTrace() {
        calls.push("trace_recording");
      },
    },
    weightChooser: {
      chooseWeights() {
        calls.push("weighting");
        return { dense: 1, lexical: 2 };
      },
    },
    ...overrides,
  };
}

function createFeatures(): QueryFeatures {
  return {
    codeSymbols: ["retrieve_memory"],
    entities: ["AUTH-241"],
    exactTerms: ["AUTH-241"],
    exactnessScore: 0.9,
    intent: "debugging",
    issueIds: ["AUTH-241"],
    projectHints: ["AUTH"],
    quotedTerms: [],
    semanticScore: 0.2,
  };
}

function createCandidate(chunkId: string, memoryId: string, rrfScore: number): HydratedRetrievalCandidate {
  return {
    chunkId,
    memory: createMemory(memoryId),
    relevantExcerpt: `Excerpt for ${chunkId}`,
    retrievalSignals: {
      rrfScore,
    },
  };
}

function createMemory(id: string): Memory {
  return {
    body: `Body for ${id}`,
    confidence: "medium",
    createdAt: BASE_TIMESTAMP,
    createdBy: "user-1",
    id,
    status: "approved",
    summary: `Summary for ${id}`,
    tags: [],
    teamId: "team-1",
    title: `Title for ${id}`,
    type: "decision",
    updatedAt: BASE_TIMESTAMP,
    visibility: "team",
  };
}
