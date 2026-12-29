import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "@effect/vitest";
import {
  ConflictError,
  InternalError,
  InvalidStateError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from "@memora/core/domain";
import type { MemoraErrorCode } from "@memora/core/domain";
import type { getLogger } from "@memora/core/logger";
import { applyMigrationsEffect, createDatabaseRepositories, loadMigrations, openSQLiteConnection } from "@memora/db";
import {
  isJSONRPCErrorResponse,
  isJSONRPCResultResponse,
  LATEST_PROTOCOL_VERSION,
  ProtocolErrorCode,
} from "@modelcontextprotocol/server";
import type { JSONRPCRequest, JSONRPCResponse, McpServer, RequestId, Transport } from "@modelcontextprotocol/server";
import { ConfigProvider, Effect, Exit, Scope } from "effect";
import { vi } from "vitest";
import { environmentConfigProvider } from "./config.js";
import { createMcpServer, makeMcpServer } from "./server.js";
import type { CallerIdentity } from "./server.js";

// The properties of a failed request's log record.
type FailureLogProperties = {
  readonly cause: string;
  readonly failure: string;
  readonly mcp: { readonly methodName: string; readonly targetName: string };
  readonly reference?: string;
};

// The properties of an operation's start or end record.
type OperationLogProperties = {
  readonly error?: { readonly type: string };
  readonly mcp: {
    readonly methodName: string;
    readonly result?: string;
    readonly targetName: string;
    readonly traceContext: string;
    readonly transport: string;
  };
};

const { failureLogMock, operationLogMock } = vi.hoisted(() => ({
  failureLogMock: vi.fn<(message: string, properties: FailureLogProperties) => void>(),
  operationLogMock: vi.fn<(level: "info" | "warn", message: string, properties: OperationLogProperties) => void>(),
}));

// Captures what the server logs for failed requests (`memora.mcp.server`) and for each operation
// (`memora.mcp.observability`); other loggers stay real.
vi.mock("@memora/core/logger", async (importOriginal) => {
  const actual = await importOriginal<{ getLogger: typeof getLogger }>();
  const operationLogger = {
    info: (message: string, properties: () => OperationLogProperties) =>
      operationLogMock("info", message, properties()),
    warn: (message: string, properties: () => OperationLogProperties) =>
      operationLogMock("warn", message, properties()),
  };

  return {
    ...actual,
    getLogger: (...args: Parameters<typeof actual.getLogger>) => {
      switch ([args[0]].flat().join(".")) {
        case "mcp.observability":
          return operationLogger;
        case "mcp.server":
          return { error: failureLogMock };
        default:
          return actual.getLogger(...args);
      }
    },
  };
});

const CALLER: CallerIdentity = { projectIds: ["project-1"], teamId: "team-1", userId: "agent-1" };
const UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/;

const temporaryDirectory = Effect.acquireRelease(
  Effect.promise(() => mkdtemp(join(tmpdir(), "memora-mcp-server-"))),
  (directory) => Effect.promise(() => rm(directory, { force: true, recursive: true })),
);

/** A migrated SQLite database file, removed with its directory when the scope closes. */
const migratedDatabasePath = Effect.gen(function* () {
  const databasePath = join(yield* temporaryDirectory, "memora.sqlite");
  yield* applyMigrationsEffect({ databasePath });
  return databasePath;
});

/** Repositories over a migrated in-memory database, closed when the scope closes. */
const inMemoryRepositories = Effect.gen(function* () {
  const connection = yield* Effect.acquireRelease(
    Effect.promise(() => openSQLiteConnection({ databasePath: ":memory:" })),
    (openConnection) => Effect.sync(() => openConnection.close()),
  );

  for (const migration of yield* Effect.promise(() => loadMigrations())) {
    connection.exec(migration.sql);
  }

  return createDatabaseRepositories(connection);
});

// What an operation's log records say about it when the server reports the `http` transport.
function httpOperation(methodName: string, targetName: string, traceContext = "absent") {
  return { methodName, targetName, traceContext, transport: "http" };
}

function toolError(code: MemoraErrorCode, message: string) {
  return {
    content: [{ text: `${code}: ${message}`, type: "text" }],
    isError: true,
    structuredContent: { error: { code, message } },
  };
}

/** An in-memory JSON-RPC client for `server`, connected and initialized until the scope closes. */
const connectClient = Effect.fnUntraced(function* (server: McpServer) {
  const pending = new Map<RequestId, (response: JSONRPCResponse) => void>();
  let nextId = 1;

  const transport: Transport = {
    async close() {
      transport.onclose?.();
    },
    async send(message) {
      if ((isJSONRPCResultResponse(message) || isJSONRPCErrorResponse(message)) && message.id !== undefined) {
        pending.get(message.id)?.(message);
        pending.delete(message.id);
      }
    },
    async start() {},
  };

  const request = (method: string, params?: JSONRPCRequest["params"]) =>
    Effect.promise(
      () =>
        new Promise<JSONRPCResponse>((resolve) => {
          const id = nextId;
          nextId += 1;
          pending.set(id, resolve);
          transport.onmessage?.({ id, jsonrpc: "2.0", method, params });
        }),
    );

  yield* Effect.acquireRelease(
    Effect.promise(() => server.connect(transport)),
    () => Effect.promise(() => server.close()),
  );
  yield* request("initialize", {
    capabilities: {},
    clientInfo: { name: "make-mcp-server-test", version: "0.0.0" },
    protocolVersion: LATEST_PROTOCOL_VERSION,
  });
  transport.onmessage?.({ jsonrpc: "2.0", method: "notifications/initialized" });

  return {
    callTool: (name: string, toolArguments: JSONRPCRequest["params"], meta?: JSONRPCRequest["params"]) =>
      request("tools/call", { _meta: meta, arguments: toolArguments, name }).pipe(
        Effect.map((response) => ("result" in response ? response.result : response.error)),
      ),
    getPrompt: (name: string, promptArguments: Record<string, string>) =>
      request("prompts/get", { arguments: promptArguments, name }).pipe(
        Effect.map((response) => ("result" in response ? response.result : response.error)),
      ),
    readResource: (uri: string) =>
      request("resources/read", { uri }).pipe(
        Effect.map((response) => ("result" in response ? response.result : response.error)),
      ),
  };
});

/** Repositories whose `getMemoryById` throws what a corrupt SQLite file makes the driver throw. */
const corruptRepositories = Effect.map(inMemoryRepositories, (repositories) => ({
  ...repositories,
  memories: {
    ...repositories.memories,
    getMemoryById: () => {
      throw new Error("database disk image is malformed");
    },
  },
}));

describe("makeMcpServer", () => {
  beforeEach(() => {
    failureLogMock.mockClear();
    operationLogMock.mockClear();
  });

  it.effect("observes each tool call, resource read, and prompt with its transport and trace context", () =>
    Effect.gen(function* () {
      const repositories = yield* inMemoryRepositories;
      const { server } = yield* makeMcpServer({ caller: CALLER, repositories, transport: "http" });
      const client = yield* connectClient(server);
      yield* client.callTool(
        "list_memory_conflicts",
        { projectId: "project-1" },
        { traceparent: "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01" },
      );
      yield* client.callTool("get_memory", { memoryId: "memory-1" });
      yield* client.readResource("memory://memory/memory-1");
      yield* client.getPrompt("use_team_memory", { query: "release checklist", teamId: "team-1" });

      const conflicts = httpOperation("tools/call", "list_memory_conflicts", "present");
      const getMemory = httpOperation("tools/call", "get_memory");
      const memoryResource = httpOperation("resources/read", "memory");
      const prompt = httpOperation("prompts/get", "use_team_memory");
      expect(operationLogMock.mock.calls).toEqual([
        ["info", "mcp_tool_call_started", { mcp: conflicts }],
        ["info", "mcp_tool_call_completed", { mcp: { ...conflicts, result: "ok" } }],
        ["info", "mcp_tool_call_started", { mcp: getMemory }],
        ["warn", "mcp_tool_call_completed", { mcp: { ...getMemory, result: "error" } }],
        ["info", "mcp_operation_started", { mcp: memoryResource }],
        [
          "warn",
          "mcp_operation_failed",
          { error: { type: expect.any(String) }, mcp: { ...memoryResource, result: "error" } },
        ],
        ["info", "mcp_operation_started", { mcp: prompt }],
        ["info", "mcp_operation_completed", { mcp: { ...prompt, result: "ok" } }],
      ]);
    }),
  );

  it.effect("reports each core error a tool call fails with as `<Tag>: <message>`", () =>
    Effect.gen(function* () {
      const repositories = yield* inMemoryRepositories;
      const failures = [
        new ValidationError({ message: "Caller scope is malformed." }),
        new UnauthorizedError({ message: "Caller token expired." }),
        new NotFoundError({ message: "Caller agent-1 was not found." }),
        new InvalidStateError({ message: "Caller agent-1 is suspended." }),
        new ConflictError({ message: "Caller agent-1 changed during the call." }),
        new InternalError({ message: "Caller lookup failed." }),
      ];

      for (const failure of failures) {
        const { server } = yield* makeMcpServer({
          getCaller: () => {
            throw failure;
          },
          repositories,
        });
        const client = yield* connectClient(server);

        expect(yield* client.callTool("get_memory", { memoryId: "memory-1" })).toEqual(
          toolError(failure._tag, failure.message),
        );
      }
    }),
  );

  it.effect("fails every tool call with InternalError when the environment names no user", () =>
    Effect.gen(function* () {
      const repositories = yield* inMemoryRepositories;
      const { server } = yield* makeMcpServer({ repositories }).pipe(
        Effect.provide(ConfigProvider.layer(environmentConfigProvider({ MEMORA_MCP_TEAM_ID: "team-1" }))),
      );
      const client = yield* connectClient(server);

      expect(yield* client.callTool("get_memory", { memoryId: "memory-1" })).toEqual(
        toolError("InternalError", "MEMORA_MCP_USER_ID is not set"),
      );
    }),
  );

  it.effect("hides what a repository threw from a tool call behind a reference to its log record", () =>
    Effect.gen(function* () {
      const { server } = yield* makeMcpServer({ caller: CALLER, repositories: yield* corruptRepositories });
      const client = yield* connectClient(server);

      const result = yield* client.callTool("get_memory", { memoryId: "memory-1" });

      expect(failureLogMock.mock.calls).toEqual([
        [
          "MCP request failed: {failure}",
          {
            cause: expect.stringContaining("[cause]: Error: database disk image is malformed"),
            failure: expect.stringContaining("database disk image is malformed"),
            mcp: { methodName: "tools/call", targetName: "get_memory" },
            reference: expect.stringMatching(UUID),
          },
        ],
      ]);
      const reference = failureLogMock.mock.calls[0]?.[1].reference;
      expect(result).toEqual(
        toolError(
          "InternalError",
          `Unexpected server failure (reference ${reference}). See the server logs for details.`,
        ),
      );
    }),
  );

  it.effect("hides what a repository threw from a resource read behind a reference to its log record", () =>
    Effect.gen(function* () {
      const { server } = yield* makeMcpServer({ caller: CALLER, repositories: yield* corruptRepositories });
      const client = yield* connectClient(server);

      const error = yield* client.readResource("memory://memory/memory-1");

      expect(failureLogMock.mock.calls).toEqual([
        [
          "MCP request failed: {failure}",
          {
            cause: expect.stringContaining("[cause]: Error: database disk image is malformed"),
            failure: expect.stringContaining("database disk image is malformed"),
            mcp: { methodName: "resources/read", targetName: "memory" },
            reference: expect.stringMatching(UUID),
          },
        ],
      ]);
      const reference = failureLogMock.mock.calls[0]?.[1].reference;
      expect(error).toEqual({
        code: ProtocolErrorCode.InternalError,
        message: `Unexpected server failure (reference ${reference}). See the server logs for details.`,
      });
    }),
  );

  it.effect("fails tool calls made after its scope closes with a clear InternalError", () =>
    Effect.gen(function* () {
      const repositories = yield* inMemoryRepositories;
      const scope = yield* Scope.make();
      const { server } = yield* makeMcpServer({ caller: CALLER, repositories }).pipe(Scope.provide(scope));
      const client = yield* connectClient(server);

      yield* Scope.close(scope, Exit.void);

      expect(yield* client.callTool("get_memory", { memoryId: "memory-1" })).toEqual(
        toolError("InternalError", "The MCP server is closed."),
      );
    }),
  );

  it.effect("closes the database it opened when its scope closes", () =>
    Effect.gen(function* () {
      const databasePath = yield* migratedDatabasePath;
      const scope = yield* Scope.make();

      yield* makeMcpServer({ caller: CALLER, databasePath }).pipe(Scope.provide(scope));
      // SQLite keeps the write-ahead log while a connection is open and removes it on the last close.
      expect(existsSync(`${databasePath}-wal`)).toBe(true);

      yield* Scope.close(scope, Exit.void);
      expect(existsSync(`${databasePath}-wal`)).toBe(false);
    }),
  );
});

describe("createMcpServer", () => {
  it.effect("closes the database it opened on close()", () =>
    Effect.gen(function* () {
      const databasePath = yield* migratedDatabasePath;
      const created = yield* Effect.promise(() => createMcpServer({ caller: CALLER, databasePath }));

      expect(existsSync(`${databasePath}-wal`)).toBe(true);

      created.close();
      expect(existsSync(`${databasePath}-wal`)).toBe(false);
    }),
  );
});
