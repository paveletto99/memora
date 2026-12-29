import { beforeEach, describe, expect, it } from "@effect/vitest";
import {
  ConflictError,
  InternalError,
  InvalidStateError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from "@memora/core/domain";
import type { MemoraError } from "@memora/core/domain";
import { PersistenceError } from "@memora/db";
import { RetrievalError } from "@memora/retrieval";
import { Cause } from "effect";
import { GraphQLError } from "graphql";
import { vi } from "vitest";
import { graphqlErrorStatus, reportGraphqlFailure, toGraphqlError } from "./graphqlErrors.js";

const { loggerErrorMock } = vi.hoisted(() => ({ loggerErrorMock: vi.fn() }));

vi.mock("@memora/core/logger", () => ({
  getLogger: () => ({ error: loggerErrorMock }),
}));

function reported(error: unknown): { code: unknown; message: string; status: number } {
  const graphqlError = toGraphqlError(error);

  return {
    code: graphqlError.extensions.code,
    message: graphqlError.message,
    status: graphqlErrorStatus(graphqlError),
  };
}

const coreErrors: ReadonlyArray<[MemoraError, number]> = [
  [new ValidationError({ message: "teamId: Invalid input: expected string, received undefined" }), 400],
  [new UnauthorizedError({ message: "Caller is not authorized for team team-2." }), 400],
  [new NotFoundError({ message: "Memory memory-1 was not found." }), 400],
  [new InvalidStateError({ message: "Invalid memory status transition: rejected -> approved." }), 400],
  [new ConflictError({ message: "Memory memory-1 must be draft before it can transition to approved." }), 400],
  [new InternalError({ message: "Failed to update memory memory-1." }), 500],
];

describe("toGraphqlError", () => {
  it.each(coreErrors)("reports %s with its tag as the code", (error, status) => {
    expect(reported(error)).toEqual({ code: error._tag, message: error.message, status });
  });

  it("reports a persistence failure by the driver's message, not the operation", () => {
    const error = new PersistenceError({
      cause: new Error("database is locked"),
      operation: "MemoryRepository.getMemoryById",
    });

    expect(reported(error)).toEqual({ code: "InternalError", message: "database is locked", status: 500 });
  });

  it("reports a retrieval failure by the error its port threw", () => {
    const lexicalFailure = new RetrievalError({
      cause: new PersistenceError({ cause: new Error("no such module: fts5"), operation: "search" }),
      stage: "lexical",
    });
    const denseFailure = new RetrievalError({ cause: new Error("Embedding service unavailable."), stage: "dense" });

    expect(reported(lexicalFailure)).toEqual({ code: "InternalError", message: "no such module: fts5", status: 500 });
    expect(reported(denseFailure)).toEqual({
      code: "InternalError",
      message: "Embedding service unavailable.",
      status: 500,
    });
  });

  it("reports zod errors as ValidationError with every issue", () => {
    const zodError = Object.assign(new Error("invalid"), {
      issues: [
        { message: "Too small: expected string to have >=1 characters", path: ["input", "teamId"] },
        { message: "Invalid input", path: [] },
      ],
      name: "ZodError",
    });

    expect(reported(zodError)).toEqual({
      code: "ValidationError",
      message: "input.teamId: Too small: expected string to have >=1 characters; input: Invalid input",
      status: 400,
    });
  });

  it("passes GraphQL errors through and reports anything else as InternalError", () => {
    const graphqlError = new GraphQLError("Cannot query field.", { extensions: { code: "GRAPHQL_VALIDATION_FAILED" } });

    expect(toGraphqlError(graphqlError)).toBe(graphqlError);
    expect(reported(new TypeError("Cannot read properties of undefined"))).toEqual({
      code: "InternalError",
      message: "Cannot read properties of undefined",
      status: 500,
    });
    expect(reported("not an error")).toEqual({ code: "InternalError", message: "Unknown GraphQL error.", status: 500 });
  });
});

describe("reportGraphqlFailure", () => {
  beforeEach(() => {
    loggerErrorMock.mockClear();
  });

  it("logs an InternalError at error level with its cause and reports it unchanged", () => {
    const failure = new InternalError({ message: "Failed to update memory memory-1." });
    const error = reportGraphqlFailure(Cause.fail(failure));

    expect({ code: error.extensions.code, message: error.message }).toEqual({
      code: "InternalError",
      message: "Failed to update memory memory-1.",
    });
    expect(loggerErrorMock.mock.calls).toEqual([
      [
        "GraphQL request failed: {failure}",
        {
          cause: expect.stringContaining("InternalError: Failed to update memory memory-1."),
          failure: "Failed to update memory memory-1.",
        },
      ],
    ]);
  });

  it("logs a repository failure with its operation and the driver error behind it", () => {
    const driverError = Object.assign(new Error("database is locked"), { name: "SqliteError" });

    reportGraphqlFailure(
      Cause.fail(new PersistenceError({ cause: driverError, operation: "MemoryRepository.getMemoryById" })),
    );

    expect(loggerErrorMock.mock.calls).toEqual([
      [
        "GraphQL request failed: {failure}",
        {
          cause: expect.stringMatching(
            /^PersistenceError: MemoryRepository\.getMemoryById failed: database is locked\n[\s\S]*\[cause\]: SqliteError: database is locked\n/,
          ),
          failure: "MemoryRepository.getMemoryById failed: database is locked",
        },
      ],
    ]);
  });

  it("logs defects, including values that are not errors", () => {
    reportGraphqlFailure(Cause.die(new TypeError("Cannot read properties of undefined")));
    reportGraphqlFailure(Cause.die("not an error"));

    expect(loggerErrorMock.mock.calls).toEqual([
      [
        "GraphQL request failed: {failure}",
        {
          cause: expect.stringContaining("TypeError: Cannot read properties of undefined\n    at "),
          failure: "Cannot read properties of undefined",
        },
      ],
      ["GraphQL request failed: {failure}", { cause: "Error: not an error", failure: "not an error" }],
    ]);
  });

  it("does not log failures a client can fix", () => {
    const zodError = Object.assign(new Error("invalid"), {
      issues: [{ message: "Invalid input", path: ["input", "teamId"] }],
      name: "ZodError",
    });
    const notFoundInRepository = new PersistenceError({
      cause: new NotFoundError({ message: "Memory memory-1 was not found." }),
      operation: "MemoryRepository.getMemoryById",
    });
    const clientErrors = [
      ...coreErrors.flatMap(([error]) => (error._tag === "InternalError" ? [] : [error])),
      zodError,
      notFoundInRepository,
      new GraphQLError("Cannot query field.", { extensions: { code: "GRAPHQL_VALIDATION_FAILED" } }),
    ];

    for (const error of clientErrors) {
      expect(reportGraphqlFailure(Cause.fail(error)).extensions.code).not.toBe("InternalError");
    }
    expect(loggerErrorMock).not.toHaveBeenCalled();
  });
});
