import { describe, expect, expectTypeOf, it } from "@effect/vitest";
import { NotFoundError } from "@memora/core/domain";
import { PersistenceError } from "@memora/db";
import { RetrievalError } from "@memora/retrieval";
import { Cause, Effect, Exit } from "effect";
import { ArtifactTextStoreError, unwrapInfrastructureErrors } from "./errors.js";

describe("unwrapInfrastructureErrors", () => {
  it.effect("replaces infrastructure failures with defects carrying the error they wrap", () =>
    Effect.gen(function* () {
      const cause = new Error("database is locked");
      const failures = [
        new PersistenceError({ cause, operation: "JobRunRepository.getJobRunById" }),
        new RetrievalError({ cause, stage: "embedding" }),
        new ArtifactTextStoreError({ cause, operation: "readArtifactText", rawTextPath: "artifacts/a.md" }),
      ];

      for (const failure of failures) {
        const exit = yield* Effect.exit(unwrapInfrastructureErrors(Effect.fail(failure)));

        expect(Exit.isFailure(exit) && Cause.hasDies(exit.cause)).toBe(true);
        expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toBe(cause);
      }
    }),
  );

  it.effect("keeps every other failure", () =>
    Effect.gen(function* () {
      const failing: Effect.Effect<never, NotFoundError | PersistenceError> = Effect.fail(
        new NotFoundError({ message: "Job run job-1 was not found." }),
      );

      const unwrapped = unwrapInfrastructureErrors(failing);

      expectTypeOf(unwrapped).toEqualTypeOf<Effect.Effect<never, NotFoundError>>();
      expect(yield* Effect.flip(unwrapped)).toMatchObject({
        _tag: "NotFoundError",
        message: "Job run job-1 was not found.",
      });
    }),
  );
});
