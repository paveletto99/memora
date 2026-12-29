import { randomUUID } from "node:crypto";
import { isMemoraError } from "@memora/core/domain";
import { getLogger } from "@memora/core/logger";
import { Cause, Predicate } from "effect";
import { GraphQLError } from "graphql";

const logger = getLogger(["api", "graphql"]);

/** One problem zod found in a GraphQL input. */
export type InputIssue = {
  readonly message: string;
  readonly path: ReadonlyArray<PropertyKey>;
};

/** The ValidationError message for rejected input: `<path>: <message>` per issue, joined with "; ". */
export function describeInputIssues(issues: ReadonlyArray<InputIssue>): string {
  return issues.map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`).join("; ");
}

/**
 * The GraphQL error clients receive for a failed request, with the public error code in
 * `extensions.code`. A failure reported as InternalError is the server's to fix, so it is logged at
 * error level under `memora.api.graphql` with its full cause; failures a client can fix are not logged.
 *
 * Core errors keep their tag as the code and their message. zod errors from injected collaborators (a
 * custom getCaller, an injected search service) become ValidationError, as service inputs do.
 * PersistenceError and RetrievalError count as what the driver or retrieval port threw.
 *
 * Any other failure, such as a driver error or a defect, can name files, tables, or hosts, so clients
 * get InternalError "Unexpected server failure (reference <id>). See the server logs for details."
 * instead, and the log record carries the same `reference`.
 */
export function reportGraphqlFailure(cause: Cause.Cause<unknown>): GraphQLError {
  const publicError = toPublicGraphqlError(Cause.squash(cause));

  if (publicError === undefined) {
    const reference = randomUUID();

    logServerFailure(cause, { reference });
    return new GraphQLError(`Unexpected server failure (reference ${reference}). See the server logs for details.`, {
      extensions: { code: "InternalError" },
    });
  }

  if (publicError.extensions.code === "InternalError") {
    logServerFailure(cause);
  }

  return publicError;
}

/** The HTTP status of a request that failed before its operation ran. */
export function graphqlErrorStatus(error: GraphQLError): number {
  return error.extensions?.code === "InternalError" ? 500 : 400;
}

function logServerFailure(cause: Cause.Cause<unknown>, context: { readonly reference?: string } = {}): void {
  const failure = Cause.squash(cause);

  logger.error("GraphQL request failed: {failure}", {
    ...context,
    cause: Cause.pretty(cause),
    failure: Predicate.isError(failure) ? failure.message : String(failure),
  });
}

// The error for a failure whose message clients may see: a GraphQL error, a core error, or a zod error.
// PersistenceError and RetrievalError wrap what the driver or a retrieval port threw, which can be a
// core error such as NotFoundError, so the wrapped error decides.
function toPublicGraphqlError(failure: unknown): GraphQLError | undefined {
  let error = failure;

  while (
    (Predicate.isTagged(error, "PersistenceError") || Predicate.isTagged(error, "RetrievalError")) &&
    Predicate.hasProperty(error, "cause")
  ) {
    error = error.cause;
  }

  if (error instanceof GraphQLError) {
    return error;
  }

  if (isMemoraError(error)) {
    return new GraphQLError(error.message, { extensions: { code: error._tag } });
  }

  if (isZodError(error)) {
    return new GraphQLError(describeInputIssues(error.issues), { extensions: { code: "ValidationError" } });
  }

  return undefined;
}

function isZodError(error: unknown): error is { readonly issues: ReadonlyArray<InputIssue> } {
  return (
    Predicate.hasProperty(error, "name") &&
    error.name === "ZodError" &&
    Predicate.hasProperty(error, "issues") &&
    Array.isArray(error.issues) &&
    error.issues.every(isInputIssue)
  );
}

function isInputIssue(value: unknown): value is InputIssue {
  return (
    Predicate.hasProperty(value, "message") &&
    Predicate.isString(value.message) &&
    Predicate.hasProperty(value, "path") &&
    Array.isArray(value.path)
  );
}
