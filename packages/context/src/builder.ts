import type { ContextPacket, MemoryConflict, RetrievedMemory } from "@memora/core";
import type { RetrievalContextBuilder, RetrievalContextBuilderInput } from "@memora/retrieval";
import {
  deduplicateCandidates,
  filterCandidates,
  formatRetrievedMemory,
  packWithinTokenBudget,
  sortCandidatesByPriority,
} from "./packing.js";
import { DEFAULT_MEMORY_TYPE_PRIORITY, DEFAULT_PROMPT_HINTS } from "./types.js";
import type { ContextPacketInput, ContextPacketResult, ContextPackingOptions, PackingStats } from "./types.js";

/**
 * Builder for constructing ContextPackets from retrieval results.
 *
 * The builder applies:
 * - Deduplication
 * - Filtering by status/expiration
 * - Priority-based sorting
 * - Token budget enforcement
 * - Excerpt formatting
 * - Conflict aggregation
 * - Prompt hint generation
 */
export class ContextPacketBuilder {
  private readonly options: Required<ContextPackingOptions>;

  constructor(options: ContextPackingOptions = {}) {
    this.options = {
      maxTokens: options.maxTokens ?? 4000,
      maxMemories: options.maxMemories ?? 10,
      maxExcerptLength: options.maxExcerptLength ?? 500,
      memoryTypePriority: options.memoryTypePriority ?? [...DEFAULT_MEMORY_TYPE_PRIORITY],
      includeDeprecated: options.includeDeprecated ?? false,
      customPromptHints: options.customPromptHints ?? [],
    };
  }

  /**
   * Build a ContextPacket from retrieval candidates.
   */
  build(input: ContextPacketInput): ContextPacketResult {
    const { query, scope, candidates, conflicts = [] } = input;

    // Track stats
    const totalCandidates = candidates.length;

    // Step 1: Deduplicate
    const { deduplicated, duplicateCount } = deduplicateCandidates(candidates);

    // Step 2: Filter by status/expiration
    const { filtered, staleCount, unauthorizedCount } = filterCandidates(deduplicated, this.options);

    // Step 3: Sort by priority
    const sorted = sortCandidatesByPriority(filtered, this.options.memoryTypePriority);

    // Step 4: Pack within token budget
    const { packed, droppedForBudget, estimatedTokens } = packWithinTokenBudget(sorted, this.options);

    // Low score items are those dropped due to budget (they were at the end of priority sort)
    const lowScoreCount = droppedForBudget;

    // Step 5: Format memories
    const memories: Array<RetrievedMemory> = packed.map((candidate) =>
      formatRetrievedMemory(candidate, this.options.maxExcerptLength),
    );

    // Step 6: Build prompt hints
    const promptHints = this.buildPromptHints(conflicts);

    // Step 7: Assemble packet
    const packet: ContextPacket = {
      query,
      scope,
      memories,
      conflicts,
      omitted: {
        lowScore: lowScoreCount,
        unauthorized: unauthorizedCount,
        stale: staleCount,
        duplicate: duplicateCount,
      },
      promptHints,
    };

    const stats: PackingStats = {
      totalCandidates,
      includedMemories: memories.length,
      estimatedTokens,
      omitted: {
        lowScore: lowScoreCount,
        unauthorized: unauthorizedCount,
        stale: staleCount,
        duplicate: duplicateCount,
        tokenBudget: droppedForBudget,
      },
    };

    return { packet, stats };
  }

  /**
   * Build prompt hints based on conflicts and options.
   */
  private buildPromptHints(conflicts: Array<MemoryConflict>): Array<string> {
    const hints = [...DEFAULT_PROMPT_HINTS];

    // Add custom hints
    hints.push(...this.options.customPromptHints);

    // Add conflict-specific hint if conflicts exist
    if (conflicts.length > 0) {
      hints.push(
        `Warning: ${conflicts.length} conflict(s) detected between retrieved memories. Review conflicts before making decisions.`,
      );
    }

    return hints;
  }
}

/**
 * Convenience function to build a ContextPacket with default options.
 */
export function buildContextPacket(input: ContextPacketInput, options?: ContextPackingOptions): ContextPacketResult {
  const builder = new ContextPacketBuilder(options);
  return builder.build(input);
}

export function createRetrievalContextBuilder(options: ContextPackingOptions = {}): RetrievalContextBuilder {
  return (input: RetrievalContextBuilderInput): ContextPacket => {
    const { packet } = buildContextPacket(
      {
        candidates: [...input.candidates],
        conflicts: [...input.conflicts],
        query: input.query,
        scope: {
          projectIds: input.scope.projectIds,
          teamId: input.scope.teamId,
        },
      },
      {
        ...options,
        includeDeprecated: input.includeDeprecated ?? options.includeDeprecated,
      },
    );

    return {
      ...packet,
      omitted: mergeOmittedCounts(input.diagnostics.omitted, packet.omitted),
    };
  };
}

/**
 * Create an empty ContextPacket for queries with no results.
 */
export function createEmptyContextPacket(
  query: string,
  scope: { teamId: string; projectIds?: Array<string> },
): ContextPacket {
  return {
    query,
    scope,
    memories: [],
    conflicts: [],
    omitted: {
      lowScore: 0,
      unauthorized: 0,
      stale: 0,
      duplicate: 0,
    },
    promptHints: [...DEFAULT_PROMPT_HINTS],
  };
}

function mergeOmittedCounts(
  retrievalOmitted: ContextPacket["omitted"],
  contextOmitted: ContextPacket["omitted"],
): ContextPacket["omitted"] {
  return {
    duplicate: retrievalOmitted.duplicate + contextOmitted.duplicate,
    lowScore: retrievalOmitted.lowScore + contextOmitted.lowScore,
    stale: retrievalOmitted.stale + contextOmitted.stale,
    unauthorized: retrievalOmitted.unauthorized + contextOmitted.unauthorized,
  };
}
