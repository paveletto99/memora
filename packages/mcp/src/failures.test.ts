import { describe, expect, it } from "@effect/vitest";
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
import { z } from "zod";
import { throwVisibleError, toolErrorResult } from "./failures.js";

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

describe("toolErrorResult", () => {
  it.each(Object.values(CORE_ERRORS).map((error) => [error._tag, error] as const))(
    "reports %s as `<Tag>: <message>`",
    (code, error) => {
      expect(toolErrorResult(Cause.fail(error))).toEqual(errorResult(code, error.message));
    },
  );

  it("reports a core error thrown inside the tool's effect by its tag", () => {
    // How a getCaller callback that throws a core error fails a tool call.
    expect(toolErrorResult(Cause.die(CORE_ERRORS.ConflictError))).toEqual(
      errorResult("ConflictError", CORE_ERRORS.ConflictError.message),
    );
  });

  it("reports what a repository threw, not the PersistenceError around it", () => {
    const sqliteError = Object.assign(new Error("database is locked"), { code: "SQLITE_BUSY", name: "SqliteError" });

    expect(
      toolErrorResult(Cause.fail(new PersistenceError({ cause: sqliteError, operation: "getMemoryById" }))),
    ).toEqual(errorResult("InternalError", "database is locked"));
    expect(
      toolErrorResult(
        Cause.fail(new PersistenceError({ cause: CORE_ERRORS.NotFoundError, operation: "getMemoryById" })),
      ),
    ).toEqual(errorResult("NotFoundError", CORE_ERRORS.NotFoundError.message));
  });

  it("reports what a retrieval port threw, not the RetrievalError around it", () => {
    expect(
      toolErrorResult(Cause.fail(new RetrievalError({ cause: new Error("hydrator offline"), stage: "hydration" }))),
    ).toEqual(errorResult("InternalError", "hydrator offline"));
  });

  it("reports a zod error as a ValidationError listing its issues", () => {
    const fieldIssues = z
      .object({ maxItems: z.number().int("must be an integer"), memoryId: z.string().min(1, "must not be empty") })
      .safeParse({ maxItems: 1.5, memoryId: "" });
    const inputIssue = z.string().min(1, "must not be empty").safeParse("");

    expect(toolErrorResult(Cause.die(fieldIssues.error))).toEqual(
      errorResult("ValidationError", "maxItems: must be an integer; memoryId: must not be empty"),
    );
    expect(toolErrorResult(Cause.die(inputIssue.error))).toEqual(
      errorResult("ValidationError", "input: must not be empty"),
    );
  });

  it("reports any other error by its message and anything else as unknown", () => {
    expect(toolErrorResult(Cause.die(new TypeError("Cannot read properties of undefined")))).toEqual(
      errorResult("InternalError", "Cannot read properties of undefined"),
    );
    expect(toolErrorResult(Cause.die("not an error"))).toEqual(errorResult("InternalError", "Unknown MCP error."));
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
