import { describe, expect, it } from "vitest";
import { createMemoryRetrievalService } from "./service.js";
import type {
  ContextPacket,
  HydratedRetrievalCandidate,
  Memory,
  MemoryRetrievalServiceDependencies,
  RankedList,
  RetrievalContextBuilderInput,
} from "./types.js";

const BASE_TIMESTAMP = "2026-05-20T09:00:00.000Z";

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
});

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
