// Context package: ContextPacket construction and prompt packing
//
// This package transforms ranked retrieval candidates into structured,
// agent-safe context packets with token budgeting and conflict presentation.

export {
  buildContextPacket,
  ContextPacketBuilder,
  createEmptyContextPacket,
} from "./builder.js";

export {
  deduplicateCandidates,
  estimateTokens,
  filterCandidates,
  formatRetrievedMemory,
  packWithinTokenBudget,
  sortCandidatesByPriority,
  truncateExcerpt,
} from "./packing.js";

export {
  DEFAULT_MEMORY_TYPE_PRIORITY,
  DEFAULT_PROMPT_HINTS,
  type ContextPacketInput,
  type ContextPacketResult,
  type ContextPackingOptions,
  type PackingStats,
} from "./types.js";
