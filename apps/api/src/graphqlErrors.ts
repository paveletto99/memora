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
 * The GraphQL error clients receive for a failed request (see `toGraphqlError`). A failure reported
 * as InternalError is the server's to fix, so it is logged at error level with its full cause, under
 * `memora.api.graphql`; failures a client can fix are not logged.
 */
export function reportGraphqlFailure(cause: Cause.Cause<unknown>): GraphQLError {
  const failure = Cause.squash(cause);
  const error = toGraphqlError(failure);

  if (error.extensions.code === "InternalError") {
    logger.error("GraphQL request failed: {failure}", {
      cause: Cause.pretty(cause),
      failure: Predicate.isError(failure) ? failure.message : String(failure),
    });
  }

  return error;
}

/**
 * Maps any failure to the GraphQL error clients receive, with the public error code in
 * `extensions.code`. Core errors keep their tag as the code. zod errors from injected collaborators
 * (a custom getCaller, an injected search service) become ValidationError, as service inputs do.
 * Any other Error becomes InternalError with its own message, and anything else
 * "Unknown GraphQL error.".
 */
export function toGraphqlError(error: unknown): GraphQLError {
  // PersistenceError and RetrievalError wrap what the driver or a retrieval port threw. Clients have
  // always seen that original error (an InternalError with the driver's message, or a core error as
  // itself), so it is reported instead of `<operation> failed: ...`.
  if (
    (Predicate.isTagged(error, "PersistenceError") || Predicate.isTagged(error, "RetrievalError")) &&
    Predicate.hasProperty(error, "cause")
  ) {
    return toGraphqlError(error.cause);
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

  if (Predicate.isError(error)) {
    return new GraphQLError(error.message, { extensions: { code: "InternalError" } });
  }

  return new GraphQLError("Unknown GraphQL error.", { extensions: { code: "InternalError" } });
}

/** The HTTP status of a request that failed before its operation ran. */
export function graphqlErrorStatus(error: GraphQLError): number {
  return error.extensions?.code === "InternalError" ? 500 : 400;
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
