import { randomUUID } from "node:crypto";
import { InternalError, isMemoraError, ValidationError } from "@memora/core/domain";
import type { MemoraError } from "@memora/core/domain";
import { getLogger } from "@memora/core/logger";
import type { CallToolResult } from "@modelcontextprotocol/server";
import { Cause, Predicate } from "effect";
import { ZodError } from "zod";

// The one place where failures become what MCP clients see.

const logger = getLogger(["mcp", "server"]);

/** The MCP request that failed: a tool call or a resource read, with the tool's or resource's name. */
export type McpFailedRequest = {
  readonly methodName: "resources/read" | "tools/call";
  readonly targetName: string;
};

/**
 * The error behind a failure, as in-process callers (the facades, a failed startup) receive it.
 * PersistenceError and RetrievalError wrap what a repository or a retrieval port threw, so the
 * wrappers are removed.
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

/** Throws the error behind a failed facade call or startup (see `visibleError`). */
export function throwVisibleError(cause: Cause.Cause<unknown>): never {
  throw visibleError(Cause.squash(cause));
}

/**
 * The core error an MCP client receives for a failed request. Core errors keep their tag and message,
 * including ones a repository or retrieval port threw, and zod errors become ValidationError listing
 * their issues. A failure reported as InternalError is the server's to fix, so it is logged at error
 * level under `memora.mcp.server` with its full cause; failures a client can fix are not logged.
 *
 * Any other failure, such as a driver error or a defect, can name files, tables, or hosts, so clients
 * get InternalError "Unexpected server failure (reference <id>). See the server logs for details."
 * instead, and the log record carries the same `reference`.
 */
export function reportMcpFailure(cause: Cause.Cause<unknown>, request: McpFailedRequest): MemoraError {
  const error = toPublicError(visibleError(Cause.squash(cause)));

  if (error === undefined) {
    const reference = randomUUID();

    logServerFailure(cause, request, { reference });
    return new InternalError({
      message: `Unexpected server failure (reference ${reference}). See the server logs for details.`,
    });
  }

  if (error._tag === "InternalError") {
    logServerFailure(cause, request);
  }

  return error;
}

/** A failed tool call: `<Tag>: <message>` with `isError: true`, for the error `reportMcpFailure` reports. */
export function toolErrorResult(cause: Cause.Cause<unknown>, toolName: string): CallToolResult {
  const { _tag: code, message } = reportMcpFailure(cause, { methodName: "tools/call", targetName: toolName });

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

function toPublicError(error: unknown): MemoraError | undefined {
  if (isMemoraError(error)) {
    return error;
  }

  if (error instanceof ZodError) {
    return new ValidationError({ message: formatZodIssues(error) });
  }

  return undefined;
}

function logServerFailure(
  cause: Cause.Cause<unknown>,
  request: McpFailedRequest,
  context: { readonly reference?: string } = {},
): void {
  const failure = Cause.squash(cause);

  logger.error("MCP request failed: {failure}", {
    ...context,
    cause: Cause.pretty(cause),
    failure: Predicate.isError(failure) ? failure.message : String(failure),
    mcp: request,
  });
}
