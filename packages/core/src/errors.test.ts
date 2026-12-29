import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import {
  ConflictError,
  InternalError,
  InvalidStateError,
  isMemoraError,
  MEMORA_ERROR_CODES,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from "./errors.js";

describe("memora errors", () => {
  it("uses the public error codes as tags", () => {
    const errors = [
      new ValidationError({ message: "bad input" }),
      new UnauthorizedError({ message: "no access" }),
      new NotFoundError({ message: "missing" }),
      new InvalidStateError({ message: "wrong state" }),
      new ConflictError({ message: "conflict" }),
      new InternalError({ message: "broken" }),
    ];

    expect(errors.map((error) => error._tag)).toEqual([...MEMORA_ERROR_CODES]);
    expect(errors.every(isMemoraError)).toBe(true);
  });

  it("can be thrown by code that does not run in Effect", () => {
    const error = new NotFoundError({ message: "Memory m1 was not found." });

    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe("Memory m1 was not found.");
    expect(() => {
      throw error;
    }).toThrow("Memory m1 was not found.");
  });

  it("rejects values that only look similar", () => {
    expect(isMemoraError(new Error("plain"))).toBe(false);
    expect(isMemoraError({ _tag: "NotFoundError" })).toBe(false);
    expect(isMemoraError({ _tag: "TimeoutError", message: "slow" })).toBe(false);
    expect(isMemoraError(undefined)).toBe(false);
  });

  it.effect("fails an Effect when yielded", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(new UnauthorizedError({ message: "Caller is not authorized for team t2." }));

      expect(error._tag).toBe("UnauthorizedError");
    }),
  );
});
