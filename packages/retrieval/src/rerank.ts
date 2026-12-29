import { ValidationError } from "@memora/core/domain";
import { RERANKING_SCORE_SIGNALS } from "./const.js";
import type { CandidateReranker, HydratedRetrievalCandidate, QueryFeatures } from "./types.js";

export function createRuleBasedReranker(): CandidateReranker {
  return {
    async rerank(
      query: string,
      candidates: ReadonlyArray<HydratedRetrievalCandidate>,
      features: QueryFeatures,
    ): Promise<ReadonlyArray<HydratedRetrievalCandidate>> {
      return ruleBasedRerank(query, candidates, features);
    },
  };
}

export function ruleBasedRerank(
  query: string,
  candidates: ReadonlyArray<HydratedRetrievalCandidate>,
  features: QueryFeatures,
): ReadonlyArray<HydratedRetrievalCandidate> {
  assertNonEmptyString(query, "query");

  return candidates
    .map((candidate, index) => ({
      candidate: applyRerankScore(candidate, features),
      index,
    }))
    .sort(
      (left, right) =>
        (right.candidate.retrievalSignals.rerankScore ?? Number.NEGATIVE_INFINITY) -
          (left.candidate.retrievalSignals.rerankScore ?? Number.NEGATIVE_INFINITY) ||
        right.candidate.retrievalSignals.rrfScore - left.candidate.retrievalSignals.rrfScore ||
        left.index - right.index,
    )
    .map(({ candidate }) => candidate);
}

function applyRerankScore(candidate: HydratedRetrievalCandidate, features: QueryFeatures): HydratedRetrievalCandidate {
  const rerankScore = calculateRerankScore(candidate, features);

  return {
    ...candidate,
    retrievalSignals: {
      ...candidate.retrievalSignals,
      rerankScore,
    },
  };
}

function calculateRerankScore(candidate: HydratedRetrievalCandidate, features: QueryFeatures): number {
  let score = candidate.retrievalSignals.rrfScore;

  if (candidate.memory.status === "approved") {
    score += RERANKING_SCORE_SIGNALS.approvedMemory;
  }

  if (candidate.memory.status === "deprecated") {
    score += RERANKING_SCORE_SIGNALS.deprecatedMemory;
  }

  if (candidate.memory.projectId && includesNormalized(features.projectHints, candidate.memory.projectId)) {
    score += RERANKING_SCORE_SIGNALS.projectMatch;
  }

  if (candidate.memory.confidence === "high") {
    score += RERANKING_SCORE_SIGNALS.highConfidence;
  }

  if (features.desiredMemoryTypes?.includes(candidate.memory.type)) {
    score += RERANKING_SCORE_SIGNALS.memoryTypeMatch;
  }

  score += countEntityMatches(candidate, features.entities) * RERANKING_SCORE_SIGNALS.entityMatch;

  if (candidate.memory.sourceArtifactId || candidate.memory.sourceSpan) {
    score += RERANKING_SCORE_SIGNALS.sourceReference;
  }

  return roundRerankScore(score);
}

function countEntityMatches(candidate: HydratedRetrievalCandidate, entities: ReadonlyArray<string>): number {
  if (entities.length === 0) {
    return 0;
  }

  const searchableText = normalizeText(
    [candidate.relevantExcerpt, candidate.memory.title, candidate.memory.summary, candidate.memory.body].join("\n"),
  );

  return uniqueStrings(entities).filter((entity) => searchableText.includes(normalizeText(entity))).length;
}

function includesNormalized(values: ReadonlyArray<string>, value: string): boolean {
  const normalizedValue = normalizeText(value);

  return values.some((candidate) => normalizeText(candidate) === normalizedValue);
}

function normalizeText(value: string): string {
  return value.toLowerCase();
}

function uniqueStrings(values: ReadonlyArray<string>): Array<string> {
  return [...new Set(values.filter((value) => value.trim().length > 0))];
}

function roundRerankScore(score: number): number {
  return Number(score.toFixed(6));
}

function assertNonEmptyString(value: string, fieldName: string): void {
  if (value.trim().length === 0) {
    throw new ValidationError({ message: `${fieldName} must be a non-empty string.` });
  }
}
