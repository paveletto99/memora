import { Predicate, Schema } from "effect";

// Expected failures shared by the GraphQL API, the MCP server, and the worker. The tags are the
// public error codes: GraphQL returns them as `extensions.code` and MCP tool errors start with
// `<tag>: <message>`, so renaming a tag changes both contracts. Every class extends Error, so code
// that has not moved to Effect yet can throw them.

export class ValidationError extends Schema.TaggedError<ValidationError>()("ValidationError", {
  message: Schema.String,
}) {}

export class UnauthorizedError extends Schema.TaggedError<UnauthorizedError>()("UnauthorizedError", {
  message: Schema.String,
}) {}

export class NotFoundError extends Schema.TaggedError<NotFoundError>()("NotFoundError", {
  message: Schema.String,
}) {}

export class InvalidStateError extends Schema.TaggedError<InvalidStateError>()("InvalidStateError", {
  message: Schema.String,
}) {}

export class ConflictError extends Schema.TaggedError<ConflictError>()("ConflictError", {
  message: Schema.String,
}) {}

export class InternalError extends Schema.TaggedError<InternalError>()("InternalError", {
  message: Schema.String,
}) {}

export type MemoraError =
  | ValidationError
  | UnauthorizedError
  | NotFoundError
  | InvalidStateError
  | ConflictError
  | InternalError;

export const MEMORA_ERROR_CODES = [
  "ValidationError",
  "UnauthorizedError",
  "NotFoundError",
  "InvalidStateError",
  "ConflictError",
  "InternalError",
] as const satisfies ReadonlyArray<MemoraError["_tag"]>;

export type MemoraErrorCode = (typeof MEMORA_ERROR_CODES)[number];

// Tag-based rather than instanceof so errors still match when two copies of this package are loaded.
export function isMemoraError(value: unknown): value is MemoraError {
  return (
    Predicate.hasProperty(value, "_tag") &&
    MEMORA_ERROR_CODES.some((code) => value._tag === code) &&
    Predicate.hasProperty(value, "message") &&
    Predicate.isString(value.message)
  );
}
