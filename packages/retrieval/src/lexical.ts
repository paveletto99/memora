import { ValidationError } from "@memora/core/domain";
import { DEFAULT_LEXICAL_LIMIT, QUOTED_TERM_PATTERN, TOKEN_PATTERN } from "./const.js";
import type {
  LexicalMemoryChunkSearchRepository,
  LexicalRetriever,
  LexicalSearchHit,
  LexicalSearchRequest,
  MemoryStatus,
} from "./types.js";

export function createLexicalRetriever(repository: LexicalMemoryChunkSearchRepository): LexicalRetriever {
  return {
    async searchLexically(input: LexicalSearchRequest): Promise<ReadonlyArray<LexicalSearchHit>> {
      validateLexicalSearchRequest(input);

      const query = buildLexicalFtsQuery(input.query);
      const memoryStatuses: Array<MemoryStatus> = input.includeDeprecated ? ["approved", "deprecated"] : ["approved"];

      const results = repository.searchMemoryChunksLexical(query, {
        limit: input.limit ?? DEFAULT_LEXICAL_LIMIT,
        memoryStatuses,
        memoryTypes: input.memoryTypes,
        projectIds: input.scope.projectIds,
        teamId: input.scope.teamId,
        updatedAfter: input.updatedAfter,
      });

      return [...results]
        .sort((left, right) => left.lexicalScore - right.lexicalScore)
        .map((result, index) => ({
          chunkId: result.id,
          memoryId: result.memoryId,
          rank: index + 1,
          score: result.lexicalScore,
        }));
    },
  };
}

export function buildLexicalFtsQuery(query: string): string {
  assertNonEmptyString(query, "query");

  const exactTerms = extractQuotedTerms(query);
  const tokens = tokenizeForLexicalQuery(query);
  const ftsTerms = uniqueStrings([...exactTerms, ...tokens]);

  if (ftsTerms.length === 0) {
    return quoteFtsValue(query.trim());
  }

  return ftsTerms.map(quoteFtsValue).join(" OR ");
}

function validateLexicalSearchRequest(input: LexicalSearchRequest): void {
  assertNonEmptyString(input.query, "query");
  assertNonEmptyString(input.scope.teamId, "scope.teamId");

  normalizeLimit(input.limit ?? DEFAULT_LEXICAL_LIMIT);

  input.scope.projectIds?.forEach((projectId) => {
    assertNonEmptyString(projectId, "scope.projectIds");
  });

  input.memoryTypes?.forEach((memoryType) => {
    assertNonEmptyString(memoryType, "memoryTypes");
  });

  if (input.updatedAfter) {
    assertNonEmptyString(input.updatedAfter, "updatedAfter");
  }
}

function tokenizeForLexicalQuery(value: string): Array<string> {
  return value.toLowerCase().match(TOKEN_PATTERN) ?? [];
}

function extractQuotedTerms(value: string): Array<string> {
  return value
    .matchAll(QUOTED_TERM_PATTERN)
    .map((match) => match[1]?.replaceAll('""', '"').trim() ?? "")
    .filter((term) => term.length > 0)
    .toArray();
}

function quoteFtsValue(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

function uniqueStrings(values: ReadonlyArray<string>): Array<string> {
  return [...new Set(values.filter((value) => value.trim().length > 0))];
}

function normalizeLimit(limit: number): number {
  if (!Number.isInteger(limit) || limit <= 0) {
    throw new ValidationError({ message: "limit must be a positive integer." });
  }

  return limit;
}

function assertNonEmptyString(value: string, fieldName: string): void {
  if (value.trim().length === 0) {
    throw new ValidationError({ message: `${fieldName} must be a non-empty string.` });
  }
}
