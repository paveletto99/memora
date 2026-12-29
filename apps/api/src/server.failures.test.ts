import type { IncomingMessage } from "node:http";
import { beforeEach, describe, expect, it } from "@effect/vitest";
import { UnauthorizedError } from "@memora/core/domain";
import { createDatabaseRepositories, loadMigrations, openSQLiteConnection } from "@memora/db";
import type { GraphqlCallerIdentity } from "@memora/schemas/graphql";
import { Effect } from "effect";
import type { ExecutionResult } from "graphql";
import { vi } from "vitest";
import { listenMemoraGraphqlServer, makeMemoraGraphqlServer } from "./server.js";
import type { MemoraGraphqlServer } from "./server.js";

const { loggerErrorMock } = vi.hoisted(() => ({ loggerErrorMock: vi.fn() }));

vi.mock("@memora/core/logger", () => ({
  getLogger: () => ({ error: loggerErrorMock, info: vi.fn() }),
  initializeLogger: vi.fn(),
}));

const CALLER: GraphqlCallerIdentity = { projectIds: [], teamId: "team-1", userId: "user-1" };
const FAILURE_LOG_MESSAGE = "GraphQL request failed: {failure}";

// Repositories over a migrated in-memory database, closed when the test's scope closes.
const inMemoryRepositories = Effect.acquireRelease(
  Effect.promise(async () => {
    const connection = await openSQLiteConnection({ databasePath: ":memory:" });
    for (const migration of await loadMigrations()) {
      connection.exec(migration.sql);
    }
    return connection;
  }),
  (connection) => Effect.sync(() => connection.close()),
).pipe(Effect.map(createDatabaseRepositories));

function failing(message: string): () => never {
  return () => {
    throw new Error(message);
  };
}

function reportedErrors(result: ExecutionResult): Array<{ code: unknown; message: string }> | undefined {
  return result.errors?.map((error) => ({ code: error.extensions.code, message: error.message }));
}

function execute(server: MemoraGraphqlServer, query: string): Effect.Effect<ExecutionResult> {
  return Effect.promise(() => server.executeOperation({ caller: CALLER, query }));
}

describe("GraphQL failures", () => {
  beforeEach(() => {
    loggerErrorMock.mockClear();
  });

  it.effect("report a repository failure by the driver's message", () =>
    Effect.gen(function* () {
      const repositories = yield* inMemoryRepositories;
      const server = yield* makeMemoraGraphqlServer({
        repositories: {
          ...repositories,
          memories: { ...repositories.memories, getMemoryById: failing("database is locked") },
        },
      });

      const result = yield* execute(server, `query { memory(id: "memory-1") { id } }`);

      expect(reportedErrors(result)).toEqual([{ code: "InternalError", message: "database is locked" }]);
      expect(loggerErrorMock.mock.calls).toEqual([
        [
          FAILURE_LOG_MESSAGE,
          {
            cause: expect.stringContaining("[cause]: Error: database is locked"),
            failure: "MemoryRepository.getMemoryById failed: database is locked",
          },
        ],
      ]);
    }),
  );

  it.effect("report a failing lexical search by the driver's message", () =>
    Effect.gen(function* () {
      const repositories = yield* inMemoryRepositories;
      const server = yield* makeMemoraGraphqlServer({
        repositories: {
          ...repositories,
          memoryChunks: { ...repositories.memoryChunks, searchMemoryChunksLexical: failing("no such module: fts5") },
        },
      });

      const result = yield* execute(
        server,
        `query { searchMemories(input: { teamId: "team-1", query: "retrieval" }) { id } }`,
      );

      expect(reportedErrors(result)).toEqual([{ code: "InternalError", message: "no such module: fts5" }]);
      expect(loggerErrorMock.mock.calls).toEqual([
        [
          FAILURE_LOG_MESSAGE,
          {
            cause: expect.stringContaining("[cause]: Error: no such module: fts5"),
            failure: "Retrieval stage lexical failed.",
          },
        ],
      ]);
    }),
  );

  it.effect("report an injected search service rejection by its message", () =>
    Effect.gen(function* () {
      const repositories = yield* inMemoryRepositories;
      const server = yield* makeMemoraGraphqlServer({
        repositories,
        retrieval: { memorySearch: { searchMemories: () => Promise.reject(new Error("vector index offline")) } },
      });

      const result = yield* execute(
        server,
        `query { searchMemories(input: { teamId: "team-1", query: "retrieval" }) { id } }`,
      );

      expect(reportedErrors(result)).toEqual([{ code: "InternalError", message: "vector index offline" }]);
      expect(loggerErrorMock.mock.calls).toEqual([
        [
          FAILURE_LOG_MESSAGE,
          { cause: expect.stringContaining("Error: vector index offline"), failure: "vector index offline" },
        ],
      ]);
    }),
  );

  it.effect("answer HTTP requests that fail before execution with the code's status", () =>
    Effect.gen(function* () {
      const repositories = yield* inMemoryRepositories;
      const server = yield* makeMemoraGraphqlServer({ getCaller: callerFromHeader, repositories });
      yield* listenMemoraGraphqlServer(server, { host: "127.0.0.1", port: 0 });
      const address = server.server.address();

      if (address === null || typeof address === "string") {
        return yield* Effect.die(new Error("The test server has no TCP address."));
      }

      const post = (body: string, caller = "valid") =>
        Effect.promise(async () => {
          const response = await fetch(`http://127.0.0.1:${address.port}/graphql`, {
            body,
            headers: { "content-type": "application/json", "x-test-caller": caller },
            method: "POST",
          });
          const payload: unknown = await response.json();

          return { payload, status: response.status };
        });
      const query = JSON.stringify({ query: `query { memory(id: "memory-1") { id } }` });

      expect(yield* post("{")).toEqual({
        payload: {
          errors: [{ extensions: { code: "ValidationError" }, message: "GraphQL request body must be valid JSON." }],
        },
        status: 400,
      });
      expect(yield* post(query, "unauthorized")).toEqual({
        payload: { errors: [{ extensions: { code: "UnauthorizedError" }, message: "Unknown session." }] },
        status: 400,
      });
      expect(yield* post(query, "broken")).toEqual({
        payload: { errors: [{ extensions: { code: "InternalError" }, message: "Session store is offline." }] },
        status: 500,
      });
      expect(yield* post(query)).toEqual({ payload: { data: { memory: null } }, status: 200 });
      // Only the server's own failure is logged, not the invalid body or the unknown session.
      expect(loggerErrorMock.mock.calls).toEqual([
        [
          FAILURE_LOG_MESSAGE,
          { cause: expect.stringContaining("Error: Session store is offline."), failure: "Session store is offline." },
        ],
      ]);
    }),
  );

  it.effect("do not log resolver failures a client can fix", () =>
    Effect.gen(function* () {
      const repositories = yield* inMemoryRepositories;
      const server = yield* makeMemoraGraphqlServer({ repositories });

      const otherTeam = yield* execute(
        server,
        `query { searchMemories(input: { teamId: "team-2", query: "retrieval" }) { id } }`,
      );
      const invalidInput = yield* execute(
        server,
        `query { searchMemories(input: { teamId: "", query: "retrieval" }) { id } }`,
      );

      expect(reportedErrors(otherTeam)).toEqual([
        { code: "UnauthorizedError", message: "Caller is not authorized for team team-2." },
      ]);
      expect(reportedErrors(invalidInput)?.map((error) => error.code)).toEqual(["ValidationError"]);
      expect(loggerErrorMock).not.toHaveBeenCalled();
    }),
  );
});

function callerFromHeader(request: IncomingMessage): GraphqlCallerIdentity {
  switch (request.headers["x-test-caller"]) {
    case "unauthorized":
      throw new UnauthorizedError({ message: "Unknown session." });
    case "broken":
      throw new Error("Session store is offline.");
    default:
      return CALLER;
  }
}
