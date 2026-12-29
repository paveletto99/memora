import { isMemoraError } from "@memora/core/domain";
import type { MemoraErrorCode } from "@memora/core/domain";
import type { CallToolResult } from "@modelcontextprotocol/server";
import { Cause, Predicate } from "effect";
import { ZodError } from "zod";

// The one place where failures become what MCP clients see.

/**
 * The error clients see for a failure. PersistenceError and RetrievalError wrap what a repository or
 * a retrieval port threw; clients have always seen that original error (its name, message, and
 * code), so the wrappers are removed.
 */
export function visibleError(failure: unknown) {
  let error = failure;

  while (
    (Predicate.isTagged(error, "PersistenceError") || Predicate.isTagged(error, "RetrievalError")) &&
    Predicate.hasProperty(error, "cause")
  ) {
    error = error.cause;
  }

  return error;
}

/** Throws the error clients see for a failed resource read or facade call. */
export function throwVisibleError(cause: Cause.Cause<unknown>): never {
  throw visibleError(Cause.squash(cause));
}

/** A failed tool call: `<Tag>: <message>` with `isError: true`, the code being a core error tag. */
export function toolErrorResult(cause: Cause.Cause<unknown>): CallToolResult {
  const { code, message } = describeToolError(visibleError(Cause.squash(cause)));

  return {
    content: [
      {
        text: `${code}: ${message}`,
        type: "text",
      },
    ],
    isError: true,
    structuredContent: {
      error: {
        code,
        message,
      },
    },
  };
}

/** zod issues as tool errors have always listed them: `<path>: <message>`, joined by `; `. */
export function formatZodIssues(error: ZodError): string {
  return error.issues.map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`).join("; ");
}

function describeToolError(error: unknown): { code: MemoraErrorCode; message: string } {
  if (isMemoraError(error)) {
    return { code: error._tag, message: error.message };
  }

  if (error instanceof ZodError) {
    return { code: "ValidationError", message: formatZodIssues(error) };
  }

  if (Predicate.isError(error)) {
    return { code: "InternalError", message: error.message };
  }

  return { code: "InternalError", message: "Unknown MCP error." };
}
