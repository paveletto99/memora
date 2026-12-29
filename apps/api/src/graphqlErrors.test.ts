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
import { graphqlErrorStatus, reportGraphqlFailure } from "./graphqlErrors.js";

// The properties of a failure's log record.
type FailureLogProperties = { readonly cause: string; readonly failure: string; readonly reference?: string };

const { loggerErrorMock } = vi.hoisted(() => ({
  loggerErrorMock: vi.fn<(message: string, properties: FailureLogProperties) => void>(),
}));

vi.mock("@memora/core/logger", () => ({
  getLogger: () => ({ error: loggerErrorMock }),
}));

const FAILURE_LOG_MESSAGE = "GraphQL request failed: {failure}";
const SERVER_FAILURE_MESSAGE =
  /^Unexpected server failure \(reference ([\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12})\)\. See the server logs for details\.$/;

const coreErrors: ReadonlyArray<[MemoraError, number]> = [
  [new ValidationError({ message: "teamId: Invalid input: expected string, received undefined" }), 400],
  [new UnauthorizedError({ message: "Caller is not authorized for team team-2." }), 400],
  [new NotFoundError({ message: "Memory memory-1 was not found." }), 400],
  [new InvalidStateError({ message: "Invalid memory status transition: rejected -> approved." }), 400],
  [new ConflictError({ message: "Memory memory-1 must be draft before it can transition to approved." }), 400],
  [new InternalError({ message: "Failed to update memory memory-1." }), 500],
];

function reported(cause: Cause.Cause<unknown>): { code: unknown; message: string; status: number } {
  const graphqlError = reportGraphqlFailure(cause);

  return {
    code: graphqlError.extensions.code,
    message: graphqlError.message,
    status: graphqlErrorStatus(graphqlError),
  };
}

// Reports a failure the server is at fault for and returns the reference its message quotes.
function serverFailureReference(cause: Cause.Cause<unknown>): string {
  const { code, message, status } = reported(cause);

  expect({ code, status }).toEqual({ code: "InternalError", status: 500 });
  const reference = SERVER_FAILURE_MESSAGE.exec(message)?.[1];
  expect(reference, message).toBeDefined();

  return reference ?? "";
}

describe("reportGraphqlFailure", () => {
  beforeEach(() => {
    loggerErrorMock.mockClear();
  });

  it.each(coreErrors)("reports %s with its tag as the code and its message", (error, status) => {
    expect(reported(Cause.fail(error))).toEqual({ code: error._tag, message: error.message, status });
  });

  it("reports a core error a repository or retrieval port threw as that error", () => {
    const notFound = new NotFoundError({ message: "Memory memory-1 was not found." });
    const invalidEmbedding = new InternalError({ message: "query embedding must contain at least one dimension." });

    expect(
      reported(Cause.fail(new PersistenceError({ cause: notFound, operation: "MemoryRepository.getMemoryById" }))),
    ).toEqual({ code: "NotFoundError", message: notFound.message, status: 400 });
    expect(reported(Cause.fail(new RetrievalError({ cause: invalidEmbedding, stage: "dense" })))).toEqual({
      code: "InternalError",
      message: invalidEmbedding.message,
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

    expect(reported(Cause.die(zodError))).toEqual({
      code: "ValidationError",
      message: "input.teamId: Too small: expected string to have >=1 characters; input: Invalid input",
      status: 400,
    });
  });

  it("passes GraphQL errors through", () => {
    const graphqlError = new GraphQLError("Cannot query field.", { extensions: { code: "GRAPHQL_VALIDATION_FAILED" } });

    expect(reportGraphqlFailure(Cause.fail(graphqlError))).toBe(graphqlError);
  });

  it("hides what a driver or retrieval port threw behind a reference to the log record", () => {
    const failures = [
      new PersistenceError({ cause: new Error("database is locked"), operation: "MemoryRepository.getMemoryById" }),
      new RetrievalError({
        cause: new PersistenceError({ cause: new Error("no such module: fts5"), operation: "search" }),
        stage: "lexical",
      }),
      new RetrievalError({ cause: new Error("Embedding service at 10.0.0.7 unavailable."), stage: "dense" }),
    ];

    const references = failures.map((failure) => serverFailureReference(Cause.fail(failure)));

    expect(new Set(references).size).toBe(failures.length);
    expect(loggerErrorMock.mock.calls.map(([, properties]) => properties.reference)).toEqual(references);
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
          reference: typeErrorReference,
        },
      ],
      [FAILURE_LOG_MESSAGE, { cause: "Error: not an error", failure: "not an error", reference: valueReference }],
    ]);
  });

  it("logs a hidden failure at error level with its operation and the driver error behind it", () => {
    const driverError = Object.assign(new Error("database is locked"), { name: "SqliteError" });
    const reference = serverFailureReference(
      Cause.fail(new PersistenceError({ cause: driverError, operation: "MemoryRepository.getMemoryById" })),
    );

    expect(loggerErrorMock.mock.calls).toEqual([
      [
        FAILURE_LOG_MESSAGE,
        {
          cause: expect.stringMatching(
            /^PersistenceError: MemoryRepository\.getMemoryById failed: database is locked\n[\s\S]*\[cause\]: SqliteError: database is locked\n/,
          ),
          failure: "MemoryRepository.getMemoryById failed: database is locked",
          reference,
        },
      ],
    ]);
  });

  it("logs an InternalError at error level with its cause and reports it unchanged", () => {
    const failure = new InternalError({ message: "Failed to update memory memory-1." });

    expect(reported(Cause.fail(failure))).toEqual({ code: "InternalError", message: failure.message, status: 500 });
    expect(loggerErrorMock.mock.calls).toEqual([
      [
        FAILURE_LOG_MESSAGE,
        {
          cause: expect.stringContaining("InternalError: Failed to update memory memory-1."),
          failure: failure.message,
        },
      ],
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
