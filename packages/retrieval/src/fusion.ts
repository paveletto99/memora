import { ValidationError } from "@memora/core/domain";
import { DEFAULT_RRF_K, RETRIEVAL_WEIGHTS } from "./const.js";
import type {
  FusedSearchHit,
  QueryFeatures,
  RankedItem,
  RankedList,
  RankFusionEngine,
  RetrievalWeightChooser,
  RetrievalWeights,
} from "./types.js";

type AccumulatedFusionHit = {
  chunkId?: string;
  denseRank?: number;
  denseScore?: number;
  firstSeen: number;
  id: string;
  lexicalRank?: number;
  lexicalScore?: number;
  memoryId?: string;
  minRank: number;
  score: number;
};

export function createRetrievalWeightChooser(): RetrievalWeightChooser {
  return {
    chooseWeights: chooseRetrievalWeights,
  };
}

export function chooseRetrievalWeights(features: QueryFeatures): RetrievalWeights {
  const base = RETRIEVAL_WEIGHTS[features.intent];

  if (features.exactnessScore > 0.75) {
    return {
      dense: base.dense,
      lexical: roundWeight(base.lexical + 0.3),
    };
  }

  if (features.semanticScore > 0.75) {
    return {
      dense: roundWeight(base.dense + 0.3),
      lexical: base.lexical,
    };
  }

  return base;
}

export function createRankFusionEngine(): RankFusionEngine {
  return {
    fuse(rankedLists: ReadonlyArray<RankedList>, options?: { k?: number }): ReadonlyArray<FusedSearchHit> {
      return weightedRRF(rankedLists, options?.k);
    },
  };
}

export function weightedRRF(rankedLists: ReadonlyArray<RankedList>, k = DEFAULT_RRF_K): ReadonlyArray<FusedSearchHit> {
  validateFusionInput(rankedLists, k);

  const scores = new Map<string, AccumulatedFusionHit>();
  let firstSeen = 0;

  for (const list of rankedLists) {
    const seenIdsForList = new Set<string>();

    list.items.forEach((item, index) => {
      if (seenIdsForList.has(item.id)) {
        return;
      }
      seenIdsForList.add(item.id);

      const rank = index + 1;
      const previous = scores.get(item.id);
      const scoreContribution = list.weight / (k + rank);
      const accumulated = previous ?? createAccumulatedFusionHit(item, firstSeen++);

      accumulated.score += scoreContribution;
      accumulated.minRank = Math.min(accumulated.minRank, rank);
      accumulated.chunkId ??= item.chunkId;
      accumulated.memoryId ??= item.memoryId;

      if (list.name === "lexical") {
        accumulated.lexicalRank ??= rank;
        accumulated.lexicalScore ??= item.score;
      } else {
        accumulated.denseRank ??= rank;
        accumulated.denseScore ??= item.score;
      }

      scores.set(item.id, accumulated);
    });
  }

  return [...scores.values()]
    .sort((left, right) => right.score - left.score || left.minRank - right.minRank || left.firstSeen - right.firstSeen)
    .map(({ chunkId, denseRank, denseScore, id, lexicalRank, lexicalScore, memoryId, score }) => ({
      chunkId,
      denseRank,
      denseScore,
      id,
      lexicalRank,
      lexicalScore,
      memoryId,
      score,
    }));
}

function createAccumulatedFusionHit(item: RankedItem, firstSeen: number): AccumulatedFusionHit {
  return {
    chunkId: item.chunkId,
    firstSeen,
    id: item.id,
    memoryId: item.memoryId,
    minRank: Number.POSITIVE_INFINITY,
    score: 0,
  };
}

function validateFusionInput(rankedLists: ReadonlyArray<RankedList>, k: number): void {
  if (!Number.isFinite(k) || k <= 0) {
    throw new ValidationError({ message: "k must be a positive number." });
  }

  rankedLists.forEach((list) => {
    if (!Number.isFinite(list.weight) || list.weight < 0) {
      throw new ValidationError({ message: "ranked list weight must be a non-negative number." });
    }

    list.items.forEach((item) => {
      assertNonEmptyString(item.id, "ranked item id");
    });
  });
}

function assertNonEmptyString(value: string, fieldName: string): void {
  if (value.trim().length === 0) {
    throw new ValidationError({ message: `${fieldName} must be a non-empty string.` });
  }
}

function roundWeight(weight: number): number {
  return Number(weight.toFixed(6));
}
