import { Effect } from "effect";
import { InvalidStateError } from "./errors.js";
import type { MemoryStatus, SkillStatus } from "./vocabulary.js";

const MEMORY_STATUS_TRANSITIONS: Readonly<Record<MemoryStatus, ReadonlyArray<MemoryStatus>>> = {
  approved: ["deprecated"],
  deprecated: [],
  draft: ["approved", "rejected"],
  rejected: [],
};

const SKILL_STATUS_TRANSITIONS: Readonly<Record<SkillStatus, ReadonlyArray<SkillStatus>>> = {
  approved: ["deprecated"],
  deprecated: [],
  draft: ["approved", "rejected"],
  rejected: [],
};

export function getValidMemoryStatusTransitions(status: MemoryStatus): ReadonlyArray<MemoryStatus> {
  return MEMORY_STATUS_TRANSITIONS[status];
}

export function isValidMemoryStatusTransition(from: MemoryStatus, to: MemoryStatus): boolean {
  return MEMORY_STATUS_TRANSITIONS[from].includes(to);
}

export const ensureValidMemoryStatusTransition = Effect.fn("Lifecycle.ensureValidMemoryStatusTransition")(function* (
  from: MemoryStatus,
  to: MemoryStatus,
) {
  if (!isValidMemoryStatusTransition(from, to)) {
    return yield* new InvalidStateError({ message: `Invalid memory status transition: ${from} -> ${to}.` });
  }
});

export function getValidSkillStatusTransitions(status: SkillStatus): ReadonlyArray<SkillStatus> {
  return SKILL_STATUS_TRANSITIONS[status];
}

export function isValidSkillStatusTransition(from: SkillStatus, to: SkillStatus): boolean {
  return SKILL_STATUS_TRANSITIONS[from].includes(to);
}

export const ensureValidSkillStatusTransition = Effect.fn("Lifecycle.ensureValidSkillStatusTransition")(function* (
  from: SkillStatus,
  to: SkillStatus,
) {
  if (!isValidSkillStatusTransition(from, to)) {
    return yield* new InvalidStateError({ message: `Invalid skill status transition: ${from} -> ${to}.` });
  }
});
