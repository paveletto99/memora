import { PassThrough } from "node:stream";
import { describe, expect, it } from "@effect/vitest";
import {
  isJSONRPCErrorResponse,
  isJSONRPCResultResponse,
  LATEST_PROTOCOL_VERSION,
  McpServer,
} from "@modelcontextprotocol/server";
import type { RequestId } from "@modelcontextprotocol/server";
import { Effect, Fiber } from "effect";
import { serveStdio } from "./transports.js";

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
