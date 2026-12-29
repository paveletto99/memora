import type { MemoryType, RetrievedMemory } from "@memora/core";
import { isRetrievedMemoryStatus } from "@memora/core/domain";
import type { HydratedRetrievalCandidate } from "@memora/retrieval";
import { DEFAULT_MEMORY_TYPE_PRIORITY } from "./types.js";
import type { ContextPackingOptions, RetrievableCandidate } from "./types.js";

/**
 * Rough token estimation based on character count.
 * Assumes ~4 characters per token on average.
 */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/**
 * Truncate text to fit within a character limit while preserving meaning.
 * Prefers sentence or word boundaries when possible.
 */
export function truncateExcerpt(text: string, maxLength: number): string {
  if (text.length <= maxLength) {
    return text;
  }

  const truncated = text.slice(0, maxLength);

  // Try to break at sentence boundary
  const lastSentence = truncated.lastIndexOf(". ");
  if (lastSentence > maxLength * 0.5) {
    return truncated.slice(0, lastSentence + 1);
  }

  // Try to break at word boundary
  const lastSpace = truncated.lastIndexOf(" ");
  if (lastSpace > maxLength * 0.7) {
    return `${truncated.slice(0, lastSpace)}...`;
  }

  return `${truncated}...`;
}

/**
 * Sort candidates by memory type priority and RRF score.
 */
export function sortCandidatesByPriority<Candidate extends HydratedRetrievalCandidate>(
  candidates: Array<Candidate>,
  priorityOrder: ReadonlyArray<MemoryType> = DEFAULT_MEMORY_TYPE_PRIORITY,
): Array<Candidate> {
  const priorityMap = new Map(priorityOrder.map((type, idx) => [type, idx]));

  return [...candidates].sort((a, b) => {
    const aPriority = priorityMap.get(a.memory.type) ?? priorityOrder.length;
    const bPriority = priorityMap.get(b.memory.type) ?? priorityOrder.length;

    // First by type priority
    if (aPriority !== bPriority) {
      return aPriority - bPriority;
    }

    // Then by RRF score (higher is better)
    return b.retrievalSignals.rrfScore - a.retrievalSignals.rrfScore;
  });
}

/**
 * Deduplicate candidates, keeping the highest scoring occurrence.
 */
export function deduplicateCandidates(candidates: Array<HydratedRetrievalCandidate>): {
  deduplicated: Array<HydratedRetrievalCandidate>;
  duplicateCount: number;
} {
  const seen = new Map<string, HydratedRetrievalCandidate>();

  for (const candidate of candidates) {
    const existing = seen.get(candidate.memory.id);
    if (!existing || candidate.retrievalSignals.rrfScore > existing.retrievalSignals.rrfScore) {
      seen.set(candidate.memory.id, candidate);
    }
  }

  return {
    deduplicated: Array.from(seen.values()),
    duplicateCount: candidates.length - seen.size,
  };
}

/**
 * Filter candidates based on packing options.
 */
export function filterCandidates(
  candidates: Array<HydratedRetrievalCandidate>,
  options: ContextPackingOptions,
): {
  filtered: Array<RetrievableCandidate>;
  staleCount: number;
  unauthorizedCount: number;
} {
  let staleCount = 0;
  let unauthorizedCount = 0;
  const filtered: Array<RetrievableCandidate> = [];

  for (const candidate of candidates) {
    const memory = candidate.memory;
    const status = memory.status;

    // Drafts and rejected memories are unreviewed or refused knowledge. Retrieval already drops them;
    // this keeps them out of the packet when a caller skips that step.
    if (!isRetrievedMemoryStatus(status)) {
      unauthorizedCount++;
      continue;
    }

    // Filter deprecated unless explicitly included
    if (status === "deprecated" && !options.includeDeprecated) {
      staleCount++;
      continue;
    }

    // Filter expired memories
    if (memory.expiresAt && new Date(memory.expiresAt) < new Date()) {
      staleCount++;
      continue;
    }

    filtered.push({ ...candidate, memory: { ...memory, status } });
  }

  return { filtered, staleCount, unauthorizedCount };
}

/**
 * Pack candidates into a token budget, returning those that fit.
 */
export function packWithinTokenBudget<Candidate extends HydratedRetrievalCandidate>(
  candidates: Array<Candidate>,
  options: ContextPackingOptions,
): {
  packed: Array<Candidate>;
  droppedForBudget: number;
  estimatedTokens: number;
} {
  const maxTokens = options.maxTokens ?? 4000;
  const maxMemories = options.maxMemories ?? 10;
  const maxExcerptLength = options.maxExcerptLength ?? 500;

  const packed: Array<Candidate> = [];
  let totalTokens = 0;
  let droppedForBudget = 0;

  for (const candidate of candidates) {
    if (packed.length >= maxMemories) {
      droppedForBudget++;
      continue;
    }

    const excerpt = truncateExcerpt(candidate.relevantExcerpt, maxExcerptLength);
    const memoryTokens = estimateMemoryTokens(candidate.memory, excerpt);

    if (totalTokens + memoryTokens > maxTokens) {
      droppedForBudget++;
      continue;
    }

    packed.push(candidate);
    totalTokens += memoryTokens;
  }

  return {
    packed,
    droppedForBudget,
    estimatedTokens: totalTokens,
  };
}

/**
 * Estimate tokens for a formatted memory entry.
 */
function estimateMemoryTokens(memory: HydratedRetrievalCandidate["memory"], excerpt: string): number {
  const parts = [memory.title, memory.summary, excerpt, memory.type];

  return parts.reduce((sum, part) => sum + estimateTokens(part || ""), 0) + 20; // overhead for formatting
}

/**
 * Transform a hydrated candidate into a RetrievedMemory.
 */
export function formatRetrievedMemory(
  candidate: RetrievableCandidate,
  maxExcerptLength: number = 500,
): RetrievedMemory {
  const memory = candidate.memory;

  return {
    id: `${memory.id}:${candidate.chunkId}`,
    memoryId: memory.id,
    chunkId: candidate.chunkId,
    type: memory.type,
    title: memory.title,
    summary: memory.summary,
    relevantExcerpt: truncateExcerpt(candidate.relevantExcerpt, maxExcerptLength),
    source: {
      artifactId: memory.sourceArtifactId,
      sourceSpan: memory.sourceSpan,
    },
    confidence: memory.confidence,
    status: memory.status,
    updatedAt: memory.updatedAt,
    retrievalSignals: candidate.retrievalSignals,
  };
}
