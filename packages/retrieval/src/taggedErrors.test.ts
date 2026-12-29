import { describe, expect, it } from "vitest";
import { dedupeByMemory } from "./dedupe.js";
import { createDenseRetriever } from "./dense.js";
import { createDeterministicEmbeddingProvider, embedTextDeterministically } from "./embeddings.js";
import { evaluateRetrievalRanking } from "./evaluation.js";
import { filterRetrievalCandidates } from "./filter.js";
import { weightedRRF } from "./fusion.js";
import { hydrateCandidates } from "./hydration.js";
import { buildLexicalFtsQuery, createLexicalRetriever } from "./lexical.js";
import { analyzeQuery } from "./queryAnalyzer.js";
import { ruleBasedRerank } from "./rerank.js";
import type { CandidateHydrationDependencies, DenseMemoryChunkVectorSearchRepository, QueryFeatures } from "./types.js";

// Callers that are not on Effect yet map thrown errors by message, and the transports map the tag
// to a public error code, so both are part of the contract.
describe("plain retrieval helpers", () => {
  it.each([
    { message: "query must be a non-empty string.", name: "analyzeQuery", run: () => analyzeQuery("   ") },
    {
      message: "query must be a non-empty string.",
      name: "buildLexicalFtsQuery",
      run: () => buildLexicalFtsQuery(" "),
    },
    { message: "k must be a positive number.", name: "weightedRRF k", run: () => weightedRRF([], 0) },
    {
      message: "ranked list weight must be a non-negative number.",
      name: "weightedRRF weight",
      run: () => weightedRRF([{ items: [], name: "lexical", weight: -1 }]),
    },
    {
      message: "ranked item id must be a non-empty string.",
      name: "weightedRRF item id",
      run: () => weightedRRF([{ items: [{ id: " " }], name: "dense", weight: 1 }]),
    },
    {
      message: "query must be a non-empty string.",
      name: "ruleBasedRerank",
      run: () => ruleBasedRerank(" ", [], createFeatures()),
    },
    {
      message: "maxChunksPerMemory must be a positive integer.",
      name: "dedupeByMemory maxChunksPerMemory",
      run: () => dedupeByMemory([], { maxChunksPerMemory: 0 }),
    },
    {
      message: "maxTotalChunks must be a positive integer.",
      name: "dedupeByMemory maxTotalChunks",
      run: () => dedupeByMemory([], { maxTotalChunks: 1.5 }),
    },
    {
      message: "k must be a positive integer.",
      name: "evaluateRetrievalRanking",
      run: () => evaluateRetrievalRanking([], { k: 0, relevantIds: [] }),
    },
    {
      message: "text must be a non-empty string.",
      name: "embedTextDeterministically text",
      run: () => embedTextDeterministically(" "),
    },
    {
      message: "dimensions must be a positive integer.",
      name: "createDeterministicEmbeddingProvider dimensions",
      run: () => createDeterministicEmbeddingProvider({ dimensions: -1 }),
    },
    {
      message: "embeddingModel must be a non-empty string.",
      name: "deterministic embedQuery",
      run: () =>
        createDeterministicEmbeddingProvider({ dimensions: 4 }).embedQuery({ embeddingModel: " ", query: "q" }),
    },
  ])("$name throws ValidationError with its existing message", ({ message, run }) => {
    expect(run).toThrow(expect.objectContaining({ _tag: "ValidationError", message }));
  });

  it.each([
    {
      message: "updatedAfter must be a valid ISO timestamp.",
      name: "filterRetrievalCandidates",
      run: () => filterRetrievalCandidates([], { query: "q", scope: { teamId: "team-1" }, updatedAfter: "not-a-date" }),
    },
    {
      message: "Fused search hit must include memoryId before hydration.",
      name: "hydrateCandidates memoryId",
      run: () => hydrateCandidates([{ id: "chunk-a", score: 0.1 }], createHydrationDependencies()),
    },
    {
      message: "limit must be a positive integer.",
      name: "hydrateCandidates limit",
      run: () => hydrateCandidates([], createHydrationDependencies(), { limit: 0 }),
    },
    {
      message: "limit must be a positive integer.",
      name: "searchLexically",
      run: () =>
        createLexicalRetriever({ searchMemoryChunksLexical: () => [] }).searchLexically({
          limit: 0,
          query: "q",
          scope: { teamId: "team-1" },
        }),
    },
    {
      message: "scope.teamId must be a non-empty string.",
      name: "searchDensely",
      run: () =>
        createDenseRetriever(createEmptyVectorRepository(), { embedQuery: () => [1] }).searchDensely({
          limit: 1,
          query: "q",
          scope: { teamId: " " },
        }),
    },
  ])("$name rejects with ValidationError with its existing message", async ({ message, run }) => {
    await expect(run()).rejects.toThrow(expect.objectContaining({ _tag: "ValidationError", message }));
  });

  // A dependency breaking its contract is a server-side failure, not invalid caller input.
  it.each([
    {
      message: "query embedding must contain at least one dimension.",
      name: "an empty query embedding",
      repository: createEmptyVectorRepository(),
      embedding: [],
    },
    {
      message: "Dense search result must include chunkId or id.",
      name: "a vector hit without chunkId or id",
      repository: { searchMemoryChunksVector: () => [{ distance: 0.1, memoryId: "memory-a" }] },
      embedding: [1],
    },
  ])("searchDensely rejects $name with InternalError", async ({ embedding, message, repository }) => {
    const retriever = createDenseRetriever(repository, { embedQuery: () => embedding });

    await expect(retriever.searchDensely({ limit: 1, query: "q", scope: { teamId: "team-1" } })).rejects.toThrow(
      expect.objectContaining({ _tag: "InternalError", message }),
    );
  });
});

function createFeatures(): QueryFeatures {
  return {
    codeSymbols: [],
    entities: [],
    exactTerms: [],
    exactnessScore: 0,
    intent: "conceptual_lookup",
    issueIds: [],
    projectHints: [],
    quotedTerms: [],
    semanticScore: 0,
  };
}

function createHydrationDependencies(): CandidateHydrationDependencies {
  return {
    chunks: { listMemoryChunksByMemoryId: () => [] },
    memories: { getMemoryById: () => null },
  };
}

function createEmptyVectorRepository(): DenseMemoryChunkVectorSearchRepository {
  return { searchMemoryChunksVector: () => [] };
}
