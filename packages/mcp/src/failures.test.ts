import { beforeEach, describe, expect, it } from "@effect/vitest";
import {
  ConflictError,
  InternalError,
  InvalidStateError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from "@memora/core/domain";
import type { MemoraError, MemoraErrorCode } from "@memora/core/domain";
import { PersistenceError } from "@memora/db";
import { RetrievalError } from "@memora/retrieval";
import { Cause } from "effect";
import { vi } from "vitest";
import { z } from "zod";
import { reportMcpFailure, throwVisibleError, toolErrorResult } from "./failures.js";

// The properties of a failure's log record.
type FailureLogProperties = {
  readonly cause: string;
  readonly failure: string;
  readonly mcp: { readonly methodName: string; readonly targetName: string };
  readonly reference?: string;
};

const { loggerErrorMock } = vi.hoisted(() => ({
  loggerErrorMock: vi.fn<(message: string, properties: FailureLogProperties) => void>(),
}));

vi.mock("@memora/core/logger", () => ({
  getLogger: () => ({ error: loggerErrorMock }),
}));

const FAILURE_LOG_MESSAGE = "MCP request failed: {failure}";
const UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/;
const GET_MEMORY_CALL = { methodName: "tools/call", targetName: "get_memory" } as const;

// One failure per core error code; adding a code without adding it here fails type checking.
const CORE_ERRORS: { [Code in MemoraErrorCode]: Extract<MemoraError, { _tag: Code }> } = {
  ConflictError: new ConflictError({ message: "Memory memory-1 changed while it was being reviewed." }),
  InternalError: new InternalError({ message: "MEMORA_MCP_USER_ID is not set" }),
  InvalidStateError: new InvalidStateError({ message: "Skill skill-1 is not approved." }),
  NotFoundError: new NotFoundError({ message: "Memory memory-1 was not found." }),
  UnauthorizedError: new UnauthorizedError({ message: "Caller is not authorized to access memory memory-1." }),
  ValidationError: new ValidationError({ message: "freshness.updatedAfter must be a valid ISO timestamp." }),
};

function errorResult(code: MemoraErrorCode, message: string) {
  return {
    content: [{ text: `${code}: ${message}`, type: "text" }],
    isError: true,
    structuredContent: { error: { code, message } },
  };
}

// Fails a get_memory call with `cause`, which the server is at fault for, and returns the reference
// of the log record it wrote, which the tool result must quote.
function serverFailureReference(cause: Cause.Cause<unknown>): string {
  const loggedBefore = loggerErrorMock.mock.calls.length;
  const result = toolErrorResult(cause, "get_memory");
  const reference = loggerErrorMock.mock.calls[loggedBefore]?.[1].reference ?? "";

  expect(reference).toMatch(UUID);
  expect(result).toEqual(
    errorResult(
      "InternalError",
      `Unexpected server failure (reference ${reference}). See the server logs for details.`,
    ),
  );

  return reference;
}

beforeEach(() => {
  loggerErrorMock.mockClear();
});

describe("toolErrorResult", () => {
  it.each(Object.values(CORE_ERRORS).map((error) => [error._tag, error] as const))(
    "reports %s as `<Tag>: <message>`",
    (code, error) => {
      expect(toolErrorResult(Cause.fail(error), "get_memory")).toEqual(errorResult(code, error.message));
    },
  );

  it("reports a core error thrown inside the tool's effect by its tag", () => {
    // How a getCaller callback that throws a core error fails a tool call.
    expect(toolErrorResult(Cause.die(CORE_ERRORS.ConflictError), "get_memory")).toEqual(
      errorResult("ConflictError", CORE_ERRORS.ConflictError.message),
    );
  });

  it("reports a core error a repository threw by its tag, not the PersistenceError around it", () => {
    expect(
      toolErrorResult(
        Cause.fail(new PersistenceError({ cause: CORE_ERRORS.NotFoundError, operation: "getMemoryById" })),
        "get_memory",
      ),
    ).toEqual(errorResult("NotFoundError", CORE_ERRORS.NotFoundError.message));
  });

  it("reports a zod error as a ValidationError listing its issues", () => {
    const fieldIssues = z
      .object({ maxItems: z.number().int("must be an integer"), memoryId: z.string().min(1, "must not be empty") })
      .safeParse({ maxItems: 1.5, memoryId: "" });
    const inputIssue = z.string().min(1, "must not be empty").safeParse("");

    expect(toolErrorResult(Cause.die(fieldIssues.error), "get_memory")).toEqual(
      errorResult("ValidationError", "maxItems: must be an integer; memoryId: must not be empty"),
    );
    expect(toolErrorResult(Cause.die(inputIssue.error), "get_memory")).toEqual(
      errorResult("ValidationError", "input: must not be empty"),
    );
  });

  it("hides what a repository or retrieval port threw behind a reference to the log record", () => {
    const sqliteError = Object.assign(new Error("database is locked"), { code: "SQLITE_BUSY", name: "SqliteError" });
    const repositoryReference = serverFailureReference(
      Cause.fail(new PersistenceError({ cause: sqliteError, operation: "getMemoryById" })),
    );
    const retrievalReference = serverFailureReference(
      Cause.fail(new RetrievalError({ cause: new Error("hydrator offline"), stage: "hydration" })),
    );

    expect(loggerErrorMock.mock.calls).toEqual([
      [
        FAILURE_LOG_MESSAGE,
        {
          cause: expect.stringMatching(
            /^PersistenceError: getMemoryById failed: database is locked\n[\s\S]*\[cause\]: SqliteError: database is locked\n/,
          ),
          failure: "getMemoryById failed: database is locked",
          mcp: GET_MEMORY_CALL,
          reference: repositoryReference,
        },
      ],
      [
        FAILURE_LOG_MESSAGE,
        {
          cause: expect.stringContaining("[cause]: Error: hydrator offline"),
          failure: "Retrieval stage hydration failed.",
          mcp: GET_MEMORY_CALL,
          reference: retrievalReference,
        },
      ],
    ]);
    expect(repositoryReference).not.toBe(retrievalReference);
  });

  it("hides defects behind a reference to the log record, including values that are not errors", () => {
    const typeErrorReference = serverFailureReference(Cause.die(new TypeError("Cannot read properties of undefined")));
    const valueReference = serverFailureReference(Cause.die("not an error"));

    expect(loggerErrorMock.mock.calls).toEqual([
      [
        FAILURE_LOG_MESSAGE,
        {
          cause: expect.stringContaining("TypeError: Cannot read properties of undefined\n    at "),
          failure: "Cannot read properties of undefined",
          mcp: GET_MEMORY_CALL,
          reference: typeErrorReference,
        },
      ],
      [
        FAILURE_LOG_MESSAGE,
        { cause: "Error: not an error", failure: "not an error", mcp: GET_MEMORY_CALL, reference: valueReference },
      ],
    ]);
  });

  it("logs an InternalError at error level with its cause and reports it unchanged", () => {
    expect(toolErrorResult(Cause.fail(CORE_ERRORS.InternalError), "get_memory")).toEqual(
      errorResult("InternalError", "MEMORA_MCP_USER_ID is not set"),
    );
    expect(loggerErrorMock.mock.calls).toEqual([
      [
        FAILURE_LOG_MESSAGE,
        {
          cause: expect.stringContaining("InternalError: MEMORA_MCP_USER_ID is not set"),
          failure: "MEMORA_MCP_USER_ID is not set",
          mcp: GET_MEMORY_CALL,
        },
      ],
    ]);
  });

  it("does not log failures a client can fix", () => {
    const clientErrors = [
      CORE_ERRORS.ConflictError,
      CORE_ERRORS.InvalidStateError,
      CORE_ERRORS.NotFoundError,
      CORE_ERRORS.UnauthorizedError,
      CORE_ERRORS.ValidationError,
      new PersistenceError({ cause: CORE_ERRORS.NotFoundError, operation: "getMemoryById" }),
      z.string().safeParse(1).error,
    ];

    for (const error of clientErrors) {
      expect(toolErrorResult(Cause.fail(error), "get_memory").structuredContent).not.toMatchObject({
        error: { code: "InternalError" },
      });
    }
    expect(loggerErrorMock).not.toHaveBeenCalled();
  });
});

describe("reportMcpFailure", () => {
  it("reports a failed resource read as the core error the SDK sends, naming the resource in the log", () => {
    const sqliteError = Object.assign(new Error("no such table: memories"), { name: "SqliteError" });
    const memoryRead = { methodName: "resources/read", targetName: "memory" } as const;

    const hidden = reportMcpFailure(
      Cause.fail(new PersistenceError({ cause: sqliteError, operation: "getMemoryById" })),
      memoryRead,
    );
    const notFound = reportMcpFailure(Cause.fail(CORE_ERRORS.NotFoundError), memoryRead);

    expect(loggerErrorMock.mock.calls).toEqual([
      [
        FAILURE_LOG_MESSAGE,
        {
          cause: expect.stringContaining("[cause]: SqliteError: no such table: memories"),
          failure: "getMemoryById failed: no such table: memories",
          mcp: memoryRead,
          reference: expect.stringMatching(UUID),
        },
      ],
    ]);
    const reference = loggerErrorMock.mock.calls[0]?.[1].reference;
    expect(hidden).toBeInstanceOf(InternalError);
    expect(hidden.message).toBe(`Unexpected server failure (reference ${reference}). See the server logs for details.`);
    expect(notFound).toBe(CORE_ERRORS.NotFoundError);
  });
});

describe("throwVisibleError", () => {
  it("throws the core error itself", () => {
    expect(thrownBy(() => throwVisibleError(Cause.fail(CORE_ERRORS.UnauthorizedError)))).toBe(
      CORE_ERRORS.UnauthorizedError,
    );
  });

  it("throws what a repository threw, with its own name and message", () => {
    const sqliteError = Object.assign(new Error("no such table: memories"), { name: "SqliteError" });

    expect(
      thrownBy(() =>
        throwVisibleError(Cause.fail(new PersistenceError({ cause: sqliteError, operation: "getMemoryById" }))),
      ),
    ).toBe(sqliteError);
  });
});

function thrownBy(run: () => void) {
  try {
    run();
  } catch (error) {
    return error;
  }

  return undefined;
}
