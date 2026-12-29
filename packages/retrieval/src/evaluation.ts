import { ValidationError } from "@memora/core/domain";
import type { RetrievalEvaluationItem, RetrievalEvaluationMetrics, RetrievalEvaluationOptions } from "./types.js";

export function evaluateRetrievalRanking(
  results: ReadonlyArray<RetrievalEvaluationItem>,
  options: RetrievalEvaluationOptions,
): RetrievalEvaluationMetrics {
  const k = normalizePositiveInteger(options.k ?? (results.length || 1), "k");
  const relevantIds = new Set(options.relevantIds);
  const topK = results.slice(0, k);

  return {
    duplicateRate: calculateDuplicateRate(results),
    meanReciprocalRank: calculateMeanReciprocalRank(results, relevantIds),
    ndcgAtK: calculateNdcgAtK(topK, relevantIds),
    precisionAtK: calculatePrecisionAtK(topK, relevantIds),
    recallAtK: calculateRecallAtK(topK, relevantIds),
  };
}

export function calculatePrecisionAtK(
  results: ReadonlyArray<RetrievalEvaluationItem>,
  relevantIds: ReadonlySet<string>,
): number {
  if (results.length === 0) {
    return 0;
  }

  return roundMetric(countRelevantResults(results, relevantIds) / results.length);
}

export function calculateRecallAtK(
  results: ReadonlyArray<RetrievalEvaluationItem>,
  relevantIds: ReadonlySet<string>,
): number {
  if (relevantIds.size === 0) {
    return 0;
  }

  return roundMetric(countRelevantResults(results, relevantIds) / relevantIds.size);
}

export function calculateMeanReciprocalRank(
  results: ReadonlyArray<RetrievalEvaluationItem>,
  relevantIds: ReadonlySet<string>,
): number {
  const firstRelevantIndex = results.findIndex((result) => relevantIds.has(result.id));

  if (firstRelevantIndex === -1) {
    return 0;
  }

  return roundMetric(1 / (firstRelevantIndex + 1));
}

export function calculateNdcgAtK(
  results: ReadonlyArray<RetrievalEvaluationItem>,
  relevantIds: ReadonlySet<string>,
): number {
  if (results.length === 0 || relevantIds.size === 0) {
    return 0;
  }

  const dcg = results.reduce(
    (score, result, index) => score + relevanceGain(result, relevantIds) / Math.log2(index + 2),
    0,
  );
  const idealRelevance = [...results]
    .map((result) => relevanceGain(result, relevantIds))
    .sort((left, right) => right - left);
  const idealDcg = idealRelevance.reduce((score, relevance, index) => score + relevance / Math.log2(index + 2), 0);

  if (idealDcg === 0) {
    return 0;
  }

  return roundMetric(dcg / idealDcg);
}

export function calculateDuplicateRate(results: ReadonlyArray<RetrievalEvaluationItem>): number {
  if (results.length === 0) {
    return 0;
  }

  const uniqueIds = new Set(results.map((result) => result.id));

  return roundMetric((results.length - uniqueIds.size) / results.length);
}

function countRelevantResults(
  results: ReadonlyArray<RetrievalEvaluationItem>,
  relevantIds: ReadonlySet<string>,
): number {
  return results.filter((result) => relevantIds.has(result.id)).length;
}

function relevanceGain(result: RetrievalEvaluationItem, relevantIds: ReadonlySet<string>): number {
  if (!relevantIds.has(result.id)) {
    return 0;
  }

  return result.relevance ?? 1;
}

function normalizePositiveInteger(value: number, fieldName: string): number {
  if (!Number.isInteger(value) || value <= 0) {
    throw new ValidationError({ message: `${fieldName} must be a positive integer.` });
  }

  return value;
}

function roundMetric(value: number): number {
  return Number(value.toFixed(6));
}
