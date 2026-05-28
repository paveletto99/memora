import { describe, expect, it } from "vitest";

import { buildLexicalFtsQuery, createLexicalRetriever } from "./lexical.js";
import type { LexicalMemoryChunkSearchOptions } from "./types.js";

describe("buildLexicalFtsQuery", () => {
  it("keeps exact identifiers and quoted phrases available to FTS", () => {
    const query = buildLexicalFtsQuery('Why did retrieve_memory fail for "AUTH-241 missing ACL"?');

    expect(query).toContain('"retrieve_memory"');
    expect(query).toContain('"auth-241"');
    expect(query).toContain('"AUTH-241 missing ACL"');
  });

  it("escapes quotes inside exact phrases", () => {
    expect(buildLexicalFtsQuery('error "no ""memory_chunks"" table"')).toContain('"no ""memory_chunks"" table"');
  });
});

describe("createLexicalRetriever", () => {
  it("delegates scoped lexical search and maps lower-is-better BM25 scores to ranks", async () => {
    const calls: Array<{ options: LexicalMemoryChunkSearchOptions; query: string }> = [];
    const retriever = createLexicalRetriever({
      searchMemoryChunksLexical(query, options) {
        calls.push({ options, query });

        return [
          { id: "chunk-slower", lexicalScore: 8.5, memoryId: "memory-2" },
          { id: "chunk-best", lexicalScore: -1.25, memoryId: "memory-1" },
        ];
      },
    });

    const hits = await retriever.searchLexically({
      includeDeprecated: true,
      limit: 2,
      memoryTypes: ["failure_lesson"],
      query: "retrieve_memory AUTH-241",
      scope: {
        projectIds: ["AUTH"],
        teamId: "team-1",
      },
      updatedAfter: "2026-05-01T00:00:00.000Z",
    });

    expect(calls).toEqual([
      {
        options: {
          limit: 2,
          memoryStatuses: ["approved", "deprecated"],
          memoryTypes: ["failure_lesson"],
          projectIds: ["AUTH"],
          teamId: "team-1",
          updatedAfter: "2026-05-01T00:00:00.000Z",
        },
        query: '"retrieve_memory" OR "auth-241"',
      },
    ]);
    expect(hits).toEqual([
      {
        chunkId: "chunk-best",
        memoryId: "memory-1",
        rank: 1,
        score: -1.25,
      },
      {
        chunkId: "chunk-slower",
        memoryId: "memory-2",
        rank: 2,
        score: 8.5,
      },
    ]);
  });

  it("uses approved memory only by default", async () => {
    let observedOptions: LexicalMemoryChunkSearchOptions | undefined;
    const retriever = createLexicalRetriever({
      searchMemoryChunksLexical(_query, options) {
        observedOptions = options;
        return [];
      },
    });

    await retriever.searchLexically({
      limit: 10,
      query: "ContextPacket",
      scope: {
        teamId: "team-1",
      },
    });

    expect(observedOptions?.memoryStatuses).toEqual(["approved"]);
  });
});
