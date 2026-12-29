import type { MemoryType, RetrievalIntent, RetrievalWeights } from "./types.js";

export const DEFAULT_LEXICAL_LIMIT = 100;
export const DEFAULT_DENSE_LIMIT = 100;
export const DEFAULT_DENSE_EMBEDDING_MODEL = "text-embedding-3-small";
export const DEFAULT_HYDRATION_LIMIT = 40;
export const DEFAULT_MAX_CHUNKS_PER_MEMORY = 2;
export const DEFAULT_RRF_K = 60;

export const RERANKING_SCORE_SIGNALS = {
  approvedMemory: 0.2,
  deprecatedMemory: -0.6,
  entityMatch: 0.2,
  highConfidence: 0.15,
  memoryTypeMatch: 0.15,
  projectMatch: 0.2,
  sourceReference: 0.05,
} as const;

export const TOKEN_PATTERN = /[a-z0-9_./:-]+/gi;
export const QUOTED_TERM_PATTERN = /"((?:[^"]|"")+)"/g;
export const ISSUE_ID_PATTERN = /\b[A-Z][A-Z0-9]+-\d+\b/gi;
export const FILE_PATH_PATTERN = /\b(?:[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_.-]+\b/g;
export const SNAKE_CASE_SYMBOL_PATTERN = /\b[A-Za-z][A-Za-z0-9]*_[A-Za-z0-9_]+\b/g;
export const CAMEL_OR_PASCAL_SYMBOL_PATTERN =
  /\b(?:[A-Za-z]*[a-z][A-Z][A-Za-z0-9]*|[A-Z][a-z]+(?:[A-Z][A-Za-z0-9]*)+)\b/g;
export const FUNCTION_CALL_PATTERN = /\b[$A-Za-z_][$\w]*\s*\(/g;
export const ACRONYM_PATTERN = /\b[A-Z]{2,}\b/g;
export const PROJECT_HINT_PATTERN = /\b(?:project_id|project id|project)\s*[:=]?\s+([A-Za-z][A-Za-z0-9_-]*)\b/gi;

export const PROJECT_HINT_STOP_WORDS = new Set(["and", "for", "id", "is", "the", "was", "with"]);

export const INTENT_MEMORY_TYPE_DEFAULTS = {
  conflict_check: ["decision", "procedure", "coding_convention"],
  conceptual_lookup: [],
  debugging: ["failure_lesson", "procedure", "decision"],
  decision_recall: ["decision"],
  exact_lookup: [],
  procedure_lookup: ["procedure", "coding_convention"],
  skill_generation: ["skill_candidate", "prompt_pattern", "procedure"],
} satisfies Record<RetrievalIntent, ReadonlyArray<MemoryType>>;

export const RETRIEVAL_WEIGHTS = {
  conflict_check: { dense: 1.2, lexical: 1.2 },
  conceptual_lookup: { dense: 1.4, lexical: 0.9 },
  debugging: { dense: 1.0, lexical: 1.5 },
  decision_recall: { dense: 1.2, lexical: 1.1 },
  exact_lookup: { dense: 0.8, lexical: 1.6 },
  procedure_lookup: { dense: 1.1, lexical: 1.2 },
  skill_generation: { dense: 1.4, lexical: 0.8 },
} satisfies Record<RetrievalIntent, RetrievalWeights>;

export const MEMORY_TYPE_HINTS = [
  { terms: ["decision", "decisions", "decide", "decided", "choose", "chose", "rationale"], type: "decision" },
  { terms: ["procedure", "procedures", "runbook", "steps", "workflow", "process"], type: "procedure" },
  {
    terms: ["convention", "conventions", "style", "lint", "format", "typing"],
    type: "coding_convention",
  },
  { terms: ["failure", "fail", "failed", "error", "incident", "bug", "outage"], type: "failure_lesson" },
  { terms: ["prompt", "prompts"], type: "prompt_pattern" },
  { terms: ["skill", "skills", "onboarding"], type: "skill_candidate" },
  { terms: ["fact", "facts"], type: "project_fact" },
  { terms: ["open question", "unknown", "unclear"], type: "open_question" },
] satisfies ReadonlyArray<{ terms: ReadonlyArray<string>; type: MemoryType }>;
