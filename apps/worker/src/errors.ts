import type { PersistenceError } from "@memora/db";
import type { RetrievalError } from "@memora/retrieval";
import { Effect, Predicate, Schema } from "effect";

// Worker failures that core does not define. Their tags are the codes the worker has always
// recorded as a failed job's `errorName`.

export class UnsupportedJobTypeError extends Schema.TaggedError<UnsupportedJobTypeError>()("UnsupportedJobTypeError", {
  message: Schema.String,
}) {}

export class ConflictDetectionError extends Schema.TaggedError<ConflictDetectionError>()("ConflictDetectionError", {
  message: Schema.String,
}) {}

/** Reading or writing an artifact's raw text failed; `cause` is what the store threw. */
export class ArtifactTextStoreError extends Schema.TaggedError<ArtifactTextStoreError>()("ArtifactTextStoreError", {
  cause: Schema.Defect(),
  operation: Schema.Literals(["readArtifactText", "writeArtifactText"]),
  rawTextPath: Schema.String,
}) {
  override get message(): string {
    return `${this.operation} failed for ${this.rawTextPath}: ${Predicate.isError(this.cause) ? this.cause.message : String(this.cause)}`;
  }
}

/** A failure that wraps what a repository, retrieval port, or artifact text store threw, as `cause`. */
export type InfrastructureError = ArtifactTextStoreError | PersistenceError | RetrievalError;

const INFRASTRUCTURE_ERROR_TAGS = [
  "ArtifactTextStoreError",
  "PersistenceError",
  "RetrievalError",
] as const satisfies ReadonlyArray<InfrastructureError["_tag"]>;

export function isInfrastructureError<E>(error: E): error is E & InfrastructureError {
  return INFRASTRUCTURE_ERROR_TAGS.some((tag) => Predicate.isTagged(error, tag));
}

/**
 * Replaces infrastructure failures with defects carrying the error they wrap. The worker has always
 * reported what a repository, retrieval port, or artifact text store threw by that error's own message
 * and name, so callers that leave Effect (the CLI, createMemoraWorkerServices) see that error.
 */
export function unwrapInfrastructureErrors<A, E, R>(
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<A, Exclude<E, E & InfrastructureError>, R> {
  // Inference picks the predicate overload for a generic `E`, so the refinement's types are explicit.
  return Effect.catchIf<A, E, R, E & InfrastructureError, never, never, never>(effect, isInfrastructureError, (error) =>
    Effect.die(error.cause),
  );
}
