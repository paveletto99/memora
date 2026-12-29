import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import {
  ensureValidMemoryStatusTransition,
  ensureValidSkillStatusTransition,
  getValidMemoryStatusTransitions,
  isValidMemoryStatusTransition,
  isValidSkillStatusTransition,
} from "./lifecycle.js";

describe("memory lifecycle helpers", () => {
  it("allows explicit review transitions and rejects invalid state jumps", () => {
    expect(getValidMemoryStatusTransitions("draft")).toEqual(["approved", "rejected"]);
    expect(isValidMemoryStatusTransition("approved", "deprecated")).toBe(true);
    expect(isValidMemoryStatusTransition("rejected", "approved")).toBe(false);
  });

  it.effect("fails an invalid transition with InvalidStateError", () =>
    Effect.gen(function* () {
      yield* ensureValidMemoryStatusTransition("draft", "approved");

      const error = yield* Effect.flip(ensureValidMemoryStatusTransition("rejected", "approved"));

      expect(error._tag).toBe("InvalidStateError");
      expect(error.message).toBe("Invalid memory status transition: rejected -> approved.");
    }),
  );
});

describe("skill lifecycle helpers", () => {
  it("uses the same draft review shape as memories", () => {
    expect(isValidSkillStatusTransition("draft", "approved")).toBe(true);
    expect(isValidSkillStatusTransition("approved", "rejected")).toBe(false);
  });

  it.effect("fails an invalid transition with InvalidStateError", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(ensureValidSkillStatusTransition("deprecated", "approved"));

      expect(error.message).toBe("Invalid skill status transition: deprecated -> approved.");
    }),
  );
});
