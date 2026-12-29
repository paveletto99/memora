import { MemoraDomainError } from "./errors.js";
import type { MemoryStatus, SkillStatus } from "./types.js";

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

export function assertValidMemoryStatusTransition(from: MemoryStatus, to: MemoryStatus): void {
  if (!isValidMemoryStatusTransition(from, to)) {
    throw new MemoraDomainError("InvalidStateError", `Invalid memory status transition: ${from} -> ${to}.`, {
      from,
      to,
    });
  }
}

export function getValidSkillStatusTransitions(status: SkillStatus): ReadonlyArray<SkillStatus> {
  return SKILL_STATUS_TRANSITIONS[status];
}

export function isValidSkillStatusTransition(from: SkillStatus, to: SkillStatus): boolean {
  return SKILL_STATUS_TRANSITIONS[from].includes(to);
}

export function assertValidSkillStatusTransition(from: SkillStatus, to: SkillStatus): void {
  if (!isValidSkillStatusTransition(from, to)) {
    throw new MemoraDomainError("InvalidStateError", `Invalid skill status transition: ${from} -> ${to}.`, {
      from,
      to,
    });
  }
}
