import { createServer, request as httpRequest } from "node:http";
import type { IncomingHttpHeaders, RequestListener, Server } from "node:http";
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
import type { CliOptions } from "./config.js";
import { httpRequestListener, serveHttp, serveStdio } from "./transports.js";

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

      expect(malformed).toMatchObject({ body: "Bad Request", status: 400 });
      expect(health).toMatchObject({ body: JSON.stringify({ status: "ok", transport: "http" }), status: 200 });
      expect(entrypointLogErrorMock).not.toHaveBeenCalled();

      yield* Fiber.interrupt(serving);
    }),
  );

  it.live("answers a method the transport does not serve with 405, unlogged, even one `new Request` refuses", () =>
    Effect.gen(function* () {
      const { port, serving } = yield* serveHttpOnAvailablePort;

      const responses = [
        yield* send({ method: "TRACE", path: "/mcp", port }),
        yield* send({ method: "PUT", path: "/mcp", port }),
      ];

      expect(responses).toEqual(
        Array.from({ length: 2 }, () => ({
          body: jsonRpcError("Method not allowed."),
          complete: true,
          headers: expect.objectContaining({ allow: "GET, POST, DELETE" }),
          status: 405,
        })),
      );
      expect(entrypointLogErrorMock).not.toHaveBeenCalled();

      yield* Fiber.interrupt(serving);
    }),
  );

  it.live("refuses /mcp requests whose Host or Origin names another host, as after DNS rebinding", () =>
    Effect.gen(function* () {
      const { port, serving } = yield* serveHttpOnAvailablePort;

      const rebound = yield* send({
        headers: { host: `attacker.example:${port}` },
        method: "POST",
        path: "/mcp",
        port,
      });
      const crossOrigin = yield* send({
        headers: { origin: "http://attacker.example" },
        method: "POST",
        path: "/mcp",
        port,
      });
      const opaqueOrigin = yield* send({ headers: { origin: "null" }, method: "POST", path: "/mcp", port });
      const health = yield* send({
        headers: { host: `attacker.example:${port}` },
        method: "GET",
        path: "/health",
        port,
      });

      expect(rebound).toMatchObject({ body: jsonRpcError("Invalid Host: attacker.example"), status: 403 });
      expect(crossOrigin).toMatchObject({ body: jsonRpcError("Invalid Origin header."), status: 403 });
      expect(opaqueOrigin).toMatchObject({ body: jsonRpcError("Invalid Origin header."), status: 403 });
      // Health checks are not MCP traffic and may come with any Host header.
      expect(health.status).toBe(200);
      expect(entrypointLogErrorMock).not.toHaveBeenCalled();

      yield* Fiber.interrupt(serving);
    }),
  );
});

describe("httpRequestListener", () => {
  beforeEach(() => {
    entrypointLogErrorMock.mockClear();
  });

  it.live("hands /mcp requests naming this server's loopback or listen address to the transport", () =>
    Effect.gen(function* () {
      const reached = { handleRequest: () => Promise.resolve(new Response("reached")) };
      const loopback = yield* serveListenerOnAvailablePort(httpRequestListener(reached, listenerOptions("127.0.0.1")));
      const everyInterface = yield* serveListenerOnAvailablePort(
        httpRequestListener(reached, listenerOptions("0.0.0.0")),
      );

      const responses = [
        yield* send({ method: "POST", path: "/mcp", port: loopback.port }),
        yield* send({
          headers: { host: `localhost:${loopback.port}` },
          method: "GET",
          path: "/mcp",
          port: loopback.port,
        }),
        yield* send({ headers: { host: "[::1]" }, method: "DELETE", path: "/mcp", port: loopback.port }),
        yield* send({
          headers: { origin: "http://localhost:3000" },
          method: "POST",
          path: "/mcp",
          port: loopback.port,
        }),
        // Listening on every interface names no host, so only the loopback names stay allowed.
        yield* send({
          headers: { host: `localhost:${everyInterface.port}` },
          method: "POST",
          path: "/mcp",
          port: everyInterface.port,
        }),
      ];
      const wildcardAddress = yield* send({
        headers: { host: "0.0.0.0" },
        method: "POST",
        path: "/mcp",
        port: everyInterface.port,
      });

      expect(responses.map(({ body, status }) => ({ body, status }))).toEqual(
        Array.from({ length: 5 }, () => ({ body: "reached", status: 200 })),
      );
      expect(wildcardAddress.status).toBe(403);

      yield* Fiber.interrupt(loopback.serving);
      yield* Fiber.interrupt(everyInterface.serving);
    }),
  );

  it.live("answers a request that fails unexpectedly with a reference to its log record", () =>
    Effect.gen(function* () {
      const failing = { handleRequest: () => Promise.reject(new TypeError("transport failed")) };
      const { port, serving } = yield* serveListenerOnAvailablePort(httpRequestListener(failing, listenerOptions()));

      const response = yield* send({ method: "POST", path: "/mcp", port });

      expect(loggedFailures()).toEqual([
        [
          "mcp_http_request_failed",
          {
            cause: expect.stringContaining("TypeError: transport failed"),
            error: { type: "TypeError" },
            http: { route: "/mcp" },
            reference: expect.stringMatching(UUID),
          },
        ],
      ]);
      const reference = loggedFailures()[0]?.[1].reference;
      expect(response).toMatchObject({
        body: JSON.stringify({
          error: `Unexpected server failure (reference ${reference}). See the server logs for details.`,
        }),
        status: 500,
      });

      yield* Fiber.interrupt(serving);
    }),
  );

  it.live("keeps serving after a response body fails partway through, and logs the failure", () =>
    Effect.gen(function* () {
      const firstChunkReceived = Promise.withResolvers<void>();
      const failingBody = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("event: message\n\n"));
          // Erroring a stream discards the chunks it still holds, so fail only once the client has one.
          void firstChunkReceived.promise.then(() => controller.error(new Error("body stream failed")));
        },
      });
      const transport = {
        handleRequest: () =>
          Promise.resolve(new Response(failingBody, { headers: { "content-type": "text/event-stream" } })),
      };
      const { port, serving } = yield* serveListenerOnAvailablePort(httpRequestListener(transport, listenerOptions()));

      // The 200 status line is already out when the body fails, so the response can only end early.
      const truncated = yield* send({ method: "GET", onFirstChunk: firstChunkReceived.resolve, path: "/mcp", port });
      yield* eventually(() => entrypointLogErrorMock.mock.calls.length === 1);
      const health = yield* send({ method: "GET", path: "/health", port });

      expect(truncated).toMatchObject({ body: "event: message\n\n", complete: false, status: 200 });
      expect(health.status).toBe(200);
      expect(loggedFailures()).toEqual([
        [
          "mcp_http_request_failed",
          {
            cause: expect.stringContaining("Error: body stream failed"),
            error: { type: "Error" },
            http: { route: "/mcp" },
            reference: expect.stringMatching(UUID),
          },
        ],
      ]);

      yield* Fiber.interrupt(serving);
    }),
  );

  it.live("does not log a client that disconnects before the response ends", () =>
    Effect.gen(function* () {
      const cancelled = Promise.withResolvers<void>();
      const endlessBody = new ReadableStream<Uint8Array>({
        cancel() {
          cancelled.resolve();
        },
        start(controller) {
          controller.enqueue(new TextEncoder().encode("event: message\n\n"));
        },
      });
      const transport = { handleRequest: () => Promise.resolve(new Response(endlessBody)) };
      const { port, serving } = yield* serveListenerOnAvailablePort(httpRequestListener(transport, listenerOptions()));

      yield* send({ disconnectAfterFirstChunk: true, method: "GET", path: "/mcp", port });
      yield* Effect.promise(() => cancelled.promise).pipe(Effect.timeout("5 seconds"));
      // The listener handles the closed connection right after it cancels the body.
      yield* Effect.sleep("20 millis");

      expect(entrypointLogErrorMock).not.toHaveBeenCalled();

      yield* Fiber.interrupt(serving);
    }),
  );
});

/** The JSON-RPC error body the listener and the SDK transport refuse a request with. */
function jsonRpcError(message: string): string {
  return JSON.stringify({ error: { code: -32_000, message }, id: null, jsonrpc: "2.0" });
}

/** The `mcp_http_request_failed` records logged so far, with their properties evaluated. */
function loggedFailures() {
  return entrypointLogErrorMock.mock.calls.map(([message, properties]) => [message, properties()] as const);
}

function listenerOptions(host = "127.0.0.1"): CliOptions {
  // The listener never reads the port: the server it is attached to listens.
  return { host, mode: "http", port: 0 };
}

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

/** Serves `listener` on 127.0.0.1 until `serving` is interrupted. */
function serveListenerOnAvailablePort(listener: RequestListener) {
  return Effect.gen(function* () {
    const port = yield* availablePort;
    const serving = yield* Effect.acquireRelease(
      Effect.callback<Server>((resume) => {
        const server = createServer(listener);
        server.listen(port, "127.0.0.1", () => resume(Effect.succeed(server)));
      }),
      (server) =>
        Effect.callback<void>((resume) => {
          server.close(() => resume(Effect.void));
          server.closeAllConnections();
        }),
    ).pipe(Effect.andThen(Effect.never), Effect.scoped, Effect.forkChild);

    yield* untilListening(port);

    return { port, serving };
  });
}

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

/**
 * Sends one HTTP request to 127.0.0.1:`port` and reads the response until it ends, breaks off
 * (`complete: false`), or, with `disconnectAfterFirstChunk`, until the first chunk arrives.
 * `onFirstChunk` runs when the first chunk of the body arrives.
 */
function send(options: {
  readonly disconnectAfterFirstChunk?: boolean;
  readonly headers?: Readonly<Record<string, string>>;
  readonly method: string;
  readonly onFirstChunk?: () => void;
  readonly path: string;
  readonly port: number;
}) {
  return Effect.tryPromise(
    () =>
      new Promise<{ body: string; complete: boolean; headers: IncomingHttpHeaders; status: number | undefined }>(
        (resolve, reject) => {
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
              const finish = () =>
                resolve({ body, complete: response.complete, headers: response.headers, status: response.statusCode });

              response.setEncoding("utf8");
              response.on("data", (chunk: string) => {
                const first = body === "";
                body += chunk;

                if (first) {
                  options.onFirstChunk?.();
                }
                if (options.disconnectAfterFirstChunk) {
                  request.destroy();
                }
              });
              // A response that breaks off emits "error" before "close"; `complete` tells it apart.
              response.on("error", finish);
              response.on("close", finish);
            },
          );

          request.on("error", reject);
          request.end();
        },
      ),
  );
}

function untilListening(port: number) {
  return Effect.gen(function* () {
    while (Exit.isFailure(yield* Effect.exit(send({ method: "GET", path: "/health", port })))) {
      yield* Effect.sleep("10 millis");
    }
  }).pipe(Effect.timeout("5 seconds"));
}
