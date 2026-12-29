import { createServer, request as httpRequest } from "node:http";
import { PassThrough } from "node:stream";
import { beforeEach, describe, expect, it } from "@effect/vitest";
import type { getLogger } from "@memora/core/logger";
import {
  isJSONRPCErrorResponse,
  isJSONRPCResultResponse,
  LATEST_PROTOCOL_VERSION,
  McpServer,
} from "@modelcontextprotocol/server";
import type { RequestId } from "@modelcontextprotocol/server";
import { Effect, Exit, Fiber } from "effect";
import { vi } from "vitest";
import { serveHttp, serveStdio } from "./transports.js";

// The properties of the record logged for an HTTP request that failed unexpectedly.
type HttpFailureLogProperties = {
  readonly cause: string;
  readonly error: { readonly type: string };
  readonly http: { readonly route: string };
  readonly reference: string;
};

const { entrypointLogErrorMock } = vi.hoisted(() => ({
  entrypointLogErrorMock: vi.fn<(message: string, properties: () => HttpFailureLogProperties) => void>(),
}));

// Captures the HTTP transport's error logs under `memora.mcp.entrypoint`; other loggers stay real.
vi.mock("@memora/core/logger", async (importOriginal) => {
  const actual = await importOriginal<{ getLogger: typeof getLogger }>();

  return {
    ...actual,
    getLogger: (...args: Parameters<typeof actual.getLogger>) =>
      [args[0]].flat().join(".") === "mcp.entrypoint" ? { error: entrypointLogErrorMock } : actual.getLogger(...args),
  };
});

const UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/;

const INITIALIZE = JSON.stringify({
  id: 1,
  jsonrpc: "2.0",
  method: "initialize",
  params: {
    capabilities: {},
    clientInfo: { name: "stdio-test", version: "0.0.0" },
    protocolVersion: LATEST_PROTOCOL_VERSION,
  },
});
const INITIALIZED = JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" });
const CALL_WAIT = JSON.stringify({
  id: 2,
  jsonrpc: "2.0",
  method: "tools/call",
  params: { arguments: {}, name: "wait" },
});
const CANCEL_WAIT = JSON.stringify({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 2 } });

describe("serveStdio", () => {
  it.live("answers the requests still running when stdin ends, then closes the server", () =>
    Effect.gen(function* () {
      const toolFinished = Promise.withResolvers<void>();
      const server = serverWithWaitingTool(toolFinished.promise);
      const stdin = new PassThrough();
      const stdout = new PassThrough();
      const responses = collectResponseIds(stdout);

      const serving = yield* serveStdio(server, stdin, stdout).pipe(Effect.scoped, Effect.forkChild);
      stdin.end(`${[INITIALIZE, INITIALIZED, CALL_WAIT].join("\n")}\n`);
      yield* eventually(() => stdin.readableEnded && responses.length === 1);

      expect(serving.pollUnsafe()).toBeUndefined();

      toolFinished.resolve();
      yield* Fiber.join(serving);

      expect(responses).toEqual([1, 2]);
      expect(server.isConnected()).toBe(false);
    }),
  );

  it.live("stops waiting for a request the client cancelled", () =>
    Effect.gen(function* () {
      const server = serverWithWaitingTool(Promise.withResolvers<void>().promise);
      const stdin = new PassThrough();
      const stdout = new PassThrough();
      const responses = collectResponseIds(stdout);

      const serving = yield* serveStdio(server, stdin, stdout).pipe(Effect.scoped, Effect.forkChild);
      stdin.end(`${[INITIALIZE, INITIALIZED, CALL_WAIT, CANCEL_WAIT].join("\n")}\n`);
      yield* Fiber.join(serving);

      expect(responses).toEqual([1]);
    }),
  );

  it.live("stops when stdout fails, even with stdin still open", () =>
    Effect.gen(function* () {
      const server = serverWithWaitingTool(Promise.withResolvers<void>().promise);
      const stdin = new PassThrough();
      const stdout = new PassThrough();
      const responses = collectResponseIds(stdout);

      const serving = yield* serveStdio(server, stdin, stdout).pipe(Effect.scoped, Effect.forkChild);
      stdin.write(`${[INITIALIZE, INITIALIZED, CALL_WAIT].join("\n")}\n`);
      yield* eventually(() => responses.length === 1);
      stdout.emit("error", new Error("write EPIPE"));
      yield* Fiber.join(serving);

      expect(stdin.readableEnded).toBe(false);
      expect(server.isConnected()).toBe(false);
    }),
  );
});

describe("serveHttp", () => {
  beforeEach(() => {
    entrypointLogErrorMock.mockClear();
  });

  it.live("answers a request whose Host header does not form a URL with 400 and keeps serving", () =>
    Effect.gen(function* () {
      const { port, serving } = yield* serveHttpOnAvailablePort;

      const malformed = yield* send({ headers: { host: "[" }, method: "GET", path: "/health", port });
      const health = yield* send({ method: "GET", path: "/health", port });

      expect(malformed).toEqual({ body: "Bad Request", status: 400 });
      expect(health).toEqual({ body: JSON.stringify({ status: "ok", transport: "http" }), status: 200 });
      expect(entrypointLogErrorMock).not.toHaveBeenCalled();

      yield* Fiber.interrupt(serving);
    }),
  );

  it.live("answers a request that fails unexpectedly with a reference to its log record", () =>
    Effect.gen(function* () {
      const { port, serving } = yield* serveHttpOnAvailablePort;

      // Building the web request for the MCP transport throws: `new Request` refuses TRACE.
      const response = yield* send({ method: "TRACE", path: "/mcp", port });

      expect(entrypointLogErrorMock.mock.calls.map(([message, properties]) => [message, properties()])).toEqual([
        [
          "mcp_http_request_failed",
          {
            cause: expect.stringContaining("TypeError: 'TRACE' HTTP method is unsupported."),
            error: { type: "TypeError" },
            http: { route: "/mcp" },
            reference: expect.stringMatching(UUID),
          },
        ],
      ]);
      const reference = entrypointLogErrorMock.mock.calls[0]?.[1]().reference;
      expect(response).toEqual({
        body: JSON.stringify({
          error: `Unexpected server failure (reference ${reference}). See the server logs for details.`,
        }),
        status: 500,
      });

      yield* Fiber.interrupt(serving);
    }),
  );
});

/** An MCP server with one tool, `wait`, that answers once `finished` resolves. */
function serverWithWaitingTool(finished: Promise<void>): McpServer {
  const server = new McpServer({ name: "stdio-test", version: "0.0.0" });

  server.registerTool("wait", { description: "Answers when the test lets it." }, async () => {
    await finished;
    return { content: [{ text: "done", type: "text" }] };
  });

  return server;
}

/** The IDs of the JSON-RPC responses written to `stdout`, in order. */
function collectResponseIds(stdout: PassThrough): Array<RequestId | undefined> {
  const ids: Array<RequestId | undefined> = [];
  let buffered = "";

  stdout.setEncoding("utf8");
  stdout.on("data", (chunk: string) => {
    buffered += chunk;
    const lines = buffered.split("\n");
    buffered = lines.pop() ?? "";

    for (const line of lines) {
      const message: unknown = JSON.parse(line);
      if (isJSONRPCResultResponse(message) || isJSONRPCErrorResponse(message)) {
        ids.push(message.id);
      }
    }
  });

  return ids;
}

function eventually(condition: () => boolean) {
  return Effect.gen(function* () {
    while (!condition()) {
      yield* Effect.sleep("5 millis");
    }
  }).pipe(Effect.timeout("5 seconds"));
}

/** Serves an MCP server without tools over HTTP on 127.0.0.1 until `serving` is interrupted. */
const serveHttpOnAvailablePort = Effect.gen(function* () {
  const port = yield* availablePort;
  const serving = yield* serveHttp(new McpServer({ name: "http-test", version: "0.0.0" }), {
    host: "127.0.0.1",
    mode: "http",
    port,
  }).pipe(Effect.scoped, Effect.forkChild);

  yield* untilListening(port);

  return { port, serving };
});

/** A TCP port on 127.0.0.1 that nothing listened on a moment ago. */
const availablePort = Effect.promise(
  () =>
    new Promise<number>((resolve, reject) => {
      const probe = createServer();

      probe.once("error", reject);
      probe.listen(0, "127.0.0.1", () => {
        const address = probe.address();

        probe.close(() => {
          if (address === null || typeof address === "string") {
            reject(new Error("The probe server has no TCP address."));
            return;
          }

          resolve(address.port);
        });
      });
    }),
);

/** Sends one HTTP request to 127.0.0.1:`port` and reads the whole response. */
function send(options: {
  readonly headers?: Readonly<Record<string, string>>;
  readonly method: string;
  readonly path: string;
  readonly port: number;
}) {
  return Effect.tryPromise(
    () =>
      new Promise<{ body: string; status: number | undefined }>((resolve, reject) => {
        const request = httpRequest(
          {
            headers: options.headers,
            host: "127.0.0.1",
            method: options.method,
            path: options.path,
            port: options.port,
          },
          (response) => {
            let body = "";

            response.setEncoding("utf8");
            response.on("data", (chunk: string) => {
              body += chunk;
            });
            response.on("end", () => resolve({ body, status: response.statusCode }));
          },
        );

        request.on("error", reject);
        request.end();
      }),
  );
}

function untilListening(port: number) {
  return Effect.gen(function* () {
    while (Exit.isFailure(yield* Effect.exit(send({ method: "GET", path: "/health", port })))) {
      yield* Effect.sleep("10 millis");
    }
  }).pipe(Effect.timeout("5 seconds"));
}
