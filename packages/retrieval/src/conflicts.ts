import type {
  ConflictDetectionInput,
  ConflictDetectionOptions,
  Memory,
  MemoryConflict,
  RetrievedMemory,
} from "./types.js";

type ConflictMemory = {
  body: string;
  expiresAt?: string;
  id: string;
  projectId?: string;
  status: Memory["status"] | RetrievedMemory["status"];
  summary: string;
  supersedesMemoryId?: string;
  title: string;
  type: Memory["type"];
  updatedAt: string;
};

type ConflictDraft = Omit<MemoryConflict, "id">;

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "be",
  "for",
  "in",
  "is",
  "of",
  "on",
  "or",
  "the",
  "to",
  "with",
]);

const NEGATIVE_GUIDANCE_PATTERN = /\b(?:avoid|disable|disallow|do not|don't|must not|never|prohibit|should not)\b/i;
const POSITIVE_GUIDANCE_PATTERN = /\b(?:allow|choose|enable|keep|must|prefer|require|should|use)\b/i;

export function createMemoryConflictDetector(options: ConflictDetectionOptions = {}) {
  return {
    detectConflicts(
      memories: ReadonlyArray<ConflictDetectionInput>,
      overrides: ConflictDetectionOptions = {},
    ): ReadonlyArray<MemoryConflict> {
      return detectConflicts(memories, { ...options, ...overrides });
    },
  };
}

export function detectConflicts(
  memories: ReadonlyArray<ConflictDetectionInput>,
  options: ConflictDetectionOptions = {},
): ReadonlyArray<MemoryConflict> {
  const uniqueMemories = uniqueByMemoryId(memories.map(toConflictMemory));
  const conflicts: Array<MemoryConflict> = [];
  const seenConflictIds = new Set<string>();

  for (let leftIndex = 0; leftIndex < uniqueMemories.length; leftIndex++) {
    for (let rightIndex = leftIndex + 1; rightIndex < uniqueMemories.length; rightIndex++) {
      const left = uniqueMemories[leftIndex];
      const right = uniqueMemories[rightIndex];

      if (!left || !right) {
        continue;
      }

      for (const conflict of detectPairConflicts(left, right, options)) {
        const hydratedConflict = {
          ...conflict,
          id: createConflictId(conflict),
        };

        if (!seenConflictIds.has(hydratedConflict.id)) {
          seenConflictIds.add(hydratedConflict.id);
          conflicts.push(hydratedConflict);
        }
      }
    }
  }

  return conflicts;
}

function detectPairConflicts(
  left: ConflictMemory,
  right: ConflictMemory,
  options: ConflictDetectionOptions,
): ReadonlyArray<ConflictDraft> {
  const conflicts: Array<ConflictDraft> = [];

  if (left.supersedesMemoryId === right.id || right.supersedesMemoryId === left.id) {
    const superseding = left.supersedesMemoryId === right.id ? left : right;
    const superseded = superseding === left ? right : left;
    conflicts.push({
      conflictType: "superseded_memory",
      explanation: `${superseding.id} supersedes ${superseded.id}; prefer the superseding memory when both are retrieved.`,
      memoryAId: superseding.id,
      memoryBId: superseded.id,
      severity: "medium",
    });
  }

  if (hasSameTopic(left, right) && hasScopeMismatch(left, right)) {
    conflicts.push({
      conflictType: "scope_mismatch",
      explanation: `${left.id} and ${right.id} discuss the same topic for different project scopes.`,
      memoryAId: left.id,
      memoryBId: right.id,
      severity: "low",
    });
  }

  if (hasSameTopic(left, right) && hasContradictoryGuidance(left, right)) {
    conflicts.push({
      conflictType: "contradictory_decision",
      explanation: `${left.id} and ${right.id} contain opposing guidance on the same topic.`,
      memoryAId: left.id,
      memoryBId: right.id,
      severity: "high",
    });
  }

  const staleMemory = findStaleMemory(left, right, options);
  if (staleMemory && hasSameTopic(left, right)) {
    const fresherMemory = staleMemory === left ? right : left;
    conflicts.push({
      conflictType: "stale_memory",
      explanation: `${staleMemory.id} appears stale relative to ${fresherMemory.id}.`,
      memoryAId: staleMemory.id,
      memoryBId: fresherMemory.id,
      severity: "medium",
    });
  }

  if (conflicts.length === 0 && hasSameTopic(left, right) && hasDifferentGuidanceText(left, right)) {
    conflicts.push({
      conflictType: "ambiguous_guidance",
      explanation: `${left.id} and ${right.id} share a topic but provide different guidance.`,
      memoryAId: left.id,
      memoryBId: right.id,
      severity: "low",
    });
  }

  return conflicts;
}

function toConflictMemory(input: ConflictDetectionInput): ConflictMemory {
  if ("memory" in input) {
    return {
      body: input.memory.body,
      expiresAt: input.memory.expiresAt,
      id: input.memory.id,
      projectId: input.memory.projectId,
      status: input.memory.status,
      summary: input.memory.summary,
      supersedesMemoryId: input.memory.supersedesMemoryId,
      title: input.memory.title,
      type: input.memory.type,
      updatedAt: input.memory.updatedAt,
    };
  }

  return {
    body: input.relevantExcerpt,
    id: input.memoryId,
    status: input.status,
    summary: input.summary,
    title: input.title,
    type: input.type,
    updatedAt: input.updatedAt,
  };
}

function uniqueByMemoryId(memories: ReadonlyArray<ConflictMemory>): Array<ConflictMemory> {
  const unique = new Map<string, ConflictMemory>();

  for (const memory of memories) {
    if (!unique.has(memory.id)) {
      unique.set(memory.id, memory);
    }
  }

  return [...unique.values()];
}

function hasSameTopic(left: ConflictMemory, right: ConflictMemory): boolean {
  if (left.type !== right.type) {
    return false;
  }

  const leftTitle = normalizeText(left.title);
  const rightTitle = normalizeText(right.title);
  if (leftTitle.length > 0 && leftTitle === rightTitle) {
    return true;
  }

  return countSharedTerms(left, right) >= 2;
}

function hasScopeMismatch(left: ConflictMemory, right: ConflictMemory): boolean {
  return Boolean(left.projectId && right.projectId && left.projectId !== right.projectId);
}

function hasContradictoryGuidance(left: ConflictMemory, right: ConflictMemory): boolean {
  const leftText = guidanceText(left);
  const rightText = guidanceText(right);

  return (
    (NEGATIVE_GUIDANCE_PATTERN.test(leftText) && hasPositiveGuidance(rightText)) ||
    (NEGATIVE_GUIDANCE_PATTERN.test(rightText) && hasPositiveGuidance(leftText))
  );
}

function hasPositiveGuidance(value: string): boolean {
  return POSITIVE_GUIDANCE_PATTERN.test(value) && !NEGATIVE_GUIDANCE_PATTERN.test(value);
}

function findStaleMemory(
  left: ConflictMemory,
  right: ConflictMemory,
  options: ConflictDetectionOptions,
): ConflictMemory | undefined {
  if (isStale(left, options) && isNewer(right, left)) {
    return left;
  }

  if (isStale(right, options) && isNewer(left, right)) {
    return right;
  }

  return undefined;
}

function isStale(memory: ConflictMemory, options: ConflictDetectionOptions): boolean {
  if (memory.status === "deprecated") {
    return true;
  }

  if (memory.expiresAt && Date.parse(memory.expiresAt) <= Date.parse(options.now ?? new Date().toISOString())) {
    return true;
  }

  return Boolean(options.staleUpdatedBefore && Date.parse(memory.updatedAt) < Date.parse(options.staleUpdatedBefore));
}

function isNewer(left: ConflictMemory, right: ConflictMemory): boolean {
  return Date.parse(left.updatedAt) >= Date.parse(right.updatedAt);
}

function hasDifferentGuidanceText(left: ConflictMemory, right: ConflictMemory): boolean {
  return normalizeText(guidanceText(left)) !== normalizeText(guidanceText(right));
}

function countSharedTerms(left: ConflictMemory, right: ConflictMemory): number {
  const leftTerms = meaningfulTerms(`${left.title} ${left.summary}`);
  const rightTerms = new Set(meaningfulTerms(`${right.title} ${right.summary}`));

  return leftTerms.filter((term) => rightTerms.has(term)).length;
}

function meaningfulTerms(value: string): Array<string> {
  return [
    ...new Set(
      normalizeText(value)
        .split(/\s+/)
        .filter((term) => term.length > 2 && !STOP_WORDS.has(term)),
    ),
  ];
}

function guidanceText(memory: ConflictMemory): string {
  return `${memory.title}\n${memory.summary}\n${memory.body}`;
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replaceAll(/[^a-z0-9_/-]+/g, " ")
    .trim();
}

function createConflictId(conflict: ConflictDraft): string {
  const [leftId, rightId] = [conflict.memoryAId, conflict.memoryBId].sort();

  return ["conflict", conflict.conflictType, leftId, rightId].map(sanitizeIdPart).join("_");
}

function sanitizeIdPart(value: string): string {
  return value.toLowerCase().replaceAll(/[^a-z0-9_-]+/g, "-");
}
