import { describe, expect, it } from "vitest";

import { MemoraDomainError } from "./errors.js";
import {
  assertValidMemoryStatusTransition,
  getValidMemoryStatusTransitions,
  isValidMemoryStatusTransition,
  isValidSkillStatusTransition,
} from "./lifecycle.js";

describe("memory lifecycle helpers", () => {
  it("allows explicit review transitions and rejects invalid state jumps", () => {
    expect(getValidMemoryStatusTransitions("draft")).toEqual(["approved", "rejected"]);
    expect(isValidMemoryStatusTransition("approved", "deprecated")).toBe(true);
    expect(isValidMemoryStatusTransition("rejected", "approved")).toBe(false);

    expect(() => assertValidMemoryStatusTransition("rejected", "approved")).toThrow(MemoraDomainError);
  });
});

describe("skill lifecycle helpers", () => {
  it("uses the same draft review shape as memories", () => {
    expect(isValidSkillStatusTransition("draft", "approved")).toBe(true);
    expect(isValidSkillStatusTransition("approved", "rejected")).toBe(false);
  });
});
