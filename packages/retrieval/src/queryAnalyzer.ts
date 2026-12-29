import { ValidationError } from "@memora/core/domain";
import {
  ACRONYM_PATTERN,
  CAMEL_OR_PASCAL_SYMBOL_PATTERN,
  FILE_PATH_PATTERN,
  FUNCTION_CALL_PATTERN,
  INTENT_MEMORY_TYPE_DEFAULTS,
  ISSUE_ID_PATTERN,
  MEMORY_TYPE_HINTS,
  PROJECT_HINT_PATTERN,
  PROJECT_HINT_STOP_WORDS,
  QUOTED_TERM_PATTERN,
  SNAKE_CASE_SYMBOL_PATTERN,
} from "./const.js";
import type { MemoryType, QueryAnalyzer, QueryFeatures, RetrievalIntent } from "./types.js";

export function createQueryAnalyzer(): QueryAnalyzer {
  return {
    analyzeQuery,
  };
}

export function analyzeQuery(query: string): QueryFeatures {
  assertNonEmptyString(query, "query");

  const quotedTerms = extractQuotedTerms(query);
  const issueIds = extractIssueIds(query);
  const filePaths = extractFilePaths(query);
  const codeSymbols = extractCodeSymbols(query);
  const acronyms = extractAcronyms(query);
  const projectHints = extractProjectHints(query, issueIds);
  const entities = uniqueStrings([...issueIds, ...filePaths, ...codeSymbols, ...acronyms, ...quotedTerms]);
  const exactTerms = uniqueStrings([...quotedTerms, ...issueIds, ...filePaths, ...codeSymbols, ...acronyms]);
  const exactnessScore = computeExactnessScore({ acronyms, codeSymbols, filePaths, issueIds, query, quotedTerms });
  const intent = inferRetrievalIntent(query, exactnessScore);
  const semanticScore = computeSemanticScore(query, intent, exactnessScore);
  const desiredMemoryTypes = inferDesiredMemoryTypes(query, intent);

  return {
    codeSymbols,
    desiredMemoryTypes: desiredMemoryTypes.length > 0 ? desiredMemoryTypes : undefined,
    entities,
    exactTerms,
    exactnessScore,
    intent,
    issueIds,
    projectHints,
    quotedTerms,
    semanticScore,
  };
}

function extractQuotedTerms(value: string): Array<string> {
  return value
    .matchAll(QUOTED_TERM_PATTERN)
    .map((match) => match[1]?.replaceAll('""', '"').trim() ?? "")
    .filter((term) => term.length > 0)
    .toArray();
}

function extractIssueIds(value: string): Array<string> {
  return uniqueStrings((value.match(ISSUE_ID_PATTERN) ?? []).map((issueId) => issueId.toUpperCase()));
}

function extractFilePaths(value: string): Array<string> {
  return uniqueStrings(value.match(FILE_PATH_PATTERN) ?? []);
}

function extractCodeSymbols(value: string): Array<string> {
  const functionCalls = [...value.matchAll(FUNCTION_CALL_PATTERN)].map((match) => match[0].replace("(", "").trim());

  return uniqueStrings([
    ...(value.match(SNAKE_CASE_SYMBOL_PATTERN) ?? []),
    ...(value.match(CAMEL_OR_PASCAL_SYMBOL_PATTERN) ?? []),
    ...functionCalls,
  ]);
}

function extractAcronyms(value: string): Array<string> {
  return uniqueStrings((value.match(ACRONYM_PATTERN) ?? []).filter((acronym) => !ISSUE_ID_PATTERN.test(acronym)));
}

function extractProjectHints(value: string, issueIds: ReadonlyArray<string>): Array<string> {
  const explicitHints = value
    .matchAll(PROJECT_HINT_PATTERN)
    .map((match) => normalizeProjectHint(match[1] ?? ""))
    .filter((hint) => hint.length > 0 && !PROJECT_HINT_STOP_WORDS.has(hint.toLowerCase()))
    .toArray();
  const issueProjectHints = issueIds.map((issueId) => issueId.split("-")[0] ?? "");

  return uniqueStrings([...explicitHints, ...issueProjectHints]);
}

function normalizeProjectHint(value: string): string {
  const trimmedValue = value.trim();
  const issueIdMatch = trimmedValue.match(ISSUE_ID_PATTERN);
  if (issueIdMatch) {
    return issueIdMatch[0].split("-")[0] ?? "";
  }

  return trimmedValue;
}

function inferRetrievalIntent(query: string, exactnessScore: number): RetrievalIntent {
  const normalizedQuery = query.toLowerCase();

  if (containsAny(normalizedQuery, ["conflict", "conflicts", "contradict", "supersede", "superseded", "ambiguous"])) {
    return "conflict_check";
  }

  if (
    containsAny(normalizedQuery, ["generate skill", "create skill", "suggest skill", "skill from", "onboarding skill"])
  ) {
    return "skill_generation";
  }

  if (
    containsAny(normalizedQuery, ["fail", "failed", "error", "exception", "bug", "debug", "troubleshoot", "incident"])
  ) {
    return "debugging";
  }

  if (containsAny(normalizedQuery, ["why did we choose", "why did we decide", "decision", "rationale", "why choose"])) {
    return "decision_recall";
  }

  if (containsAny(normalizedQuery, ["how to", "how do i", "how do we", "steps", "procedure", "runbook", "workflow"])) {
    return "procedure_lookup";
  }

  if (exactnessScore >= 0.55) {
    return "exact_lookup";
  }

  return "conceptual_lookup";
}

function inferDesiredMemoryTypes(query: string, intent: RetrievalIntent): Array<MemoryType> {
  const normalizedQuery = query.toLowerCase();
  const hintedTypes = MEMORY_TYPE_HINTS.flatMap((hint) =>
    hint.terms.some((term) => normalizedQuery.includes(term)) ? [hint.type] : [],
  );

  return uniqueMemoryTypes([...hintedTypes, ...INTENT_MEMORY_TYPE_DEFAULTS[intent]]);
}

function computeExactnessScore(input: {
  acronyms: ReadonlyArray<string>;
  codeSymbols: ReadonlyArray<string>;
  filePaths: ReadonlyArray<string>;
  issueIds: ReadonlyArray<string>;
  query: string;
  quotedTerms: ReadonlyArray<string>;
}): number {
  let score = 0;

  score += Math.min(input.quotedTerms.length * 0.2, 0.25);
  score += Math.min(input.issueIds.length * 0.25, 0.3);
  score += Math.min(input.codeSymbols.length * 0.18, 0.32);
  score += Math.min(input.filePaths.length * 0.4, 0.4);
  score += Math.min(input.acronyms.length * 0.08, 0.16);

  if (containsAny(input.query.toLowerCase(), ["no such", "exception", "stack trace", "error", "fail", "failed"])) {
    score += 0.15;
  }

  return clampScore(score);
}

function computeSemanticScore(query: string, intent: RetrievalIntent, exactnessScore: number): number {
  const normalizedQuery = query.toLowerCase();
  let score = 0.2;

  if (containsAny(normalizedQuery, ["how", "why", "should", "rationale", "design", "safely", "concept", "approach"])) {
    score += 0.25;
  }

  if (containsAny(normalizedQuery, ["agent", "agents", "memory", "shared", "team", "governance", "architecture"])) {
    score += 0.2;
  }

  if (["conceptual_lookup", "decision_recall", "procedure_lookup", "skill_generation"].includes(intent)) {
    score += 0.2;
  }

  if (intent === "debugging") {
    score += 0.05;
  }

  if (exactnessScore >= 0.75) {
    score -= 0.1;
  }

  return clampScore(score);
}

function containsAny(value: string, terms: ReadonlyArray<string>): boolean {
  return terms.some((term) => value.includes(term));
}

function clampScore(score: number): number {
  return Number(Math.min(1, Math.max(0, score)).toFixed(2));
}

function uniqueStrings(values: ReadonlyArray<string>): Array<string> {
  return [...new Set(values.filter((value) => value.trim().length > 0))];
}

function uniqueMemoryTypes(values: ReadonlyArray<MemoryType>): Array<MemoryType> {
  return [...new Set(values)];
}

function assertNonEmptyString(value: string, fieldName: string): void {
  if (value.trim().length === 0) {
    throw new ValidationError({ message: `${fieldName} must be a non-empty string.` });
  }
}
