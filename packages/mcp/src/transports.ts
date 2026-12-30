import { createServer } from "node:http";
import type { IncomingMessage, RequestListener, Server, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import type { Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { getLogger } from "@memora/core/logger";
import {
  isJSONRPCErrorResponse,
  isJSONRPCNotification,
  isJSONRPCRequest,
  isJSONRPCResultResponse,
  localhostAllowedHostnames,
  StdioServerTransport,
  validateHostHeader,
  WebStandardStreamableHTTPServerTransport,
} from "@modelcontextprotocol/server";
import type { JSONRPCMessage, McpServer, MessageExtraInfo, RequestId, Transport } from "@modelcontextprotocol/server";
import { Cause, Deferred, Effect, Predicate } from "effect";
import type { CliOptions } from "./config.js";
import { recordMcpHttpResponse } from "./observability.js";

// The CLI's transports. Each serves the MCP server for the life of the surrounding scope and closes
// what it opened when the scope closes.

const logger = getLogger(["mcp", "entrypoint"]);

/** The methods the streamable HTTP transport serves at `/mcp`. */
const MCP_HTTP_METHODS = ["GET", "POST", "DELETE"];

/** JSON-RPC's implementation-defined server error: the code the SDK transport refuses requests with. */
const JSON_RPC_SERVER_ERROR = -32_000;

/** Listen addresses that mean every interface, so they name no host a client would use. */
const WILDCARD_HOSTNAMES = new Set(["0.0.0.0", "[::]"]);

/**
 * Serves `server` over streamable HTTP at `/mcp`, one MCP session per process, with `/health` beside
 * it, until interrupted.
 */
export const serveHttp = Effect.fnUntraced(function* (server: McpServer, options: CliOptions) {
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: () => crypto.randomUUID(),
  });

  yield* connect(server, transport);
  yield* Effect.acquireRelease(listenHttp(createServer(httpRequestListener(transport, options)), options), closeHttp);
  yield* Effect.logInfo(`memora MCP HTTP server listening on http://${options.host}:${options.port}/mcp`);

  return yield* Effect.never;
});

/** What the HTTP listener uses of the SDK transport. */
export type McpHttpTransport = Pick<WebStandardStreamableHTTPServerTransport, "handleRequest">;

/**
 * Answers `/health` and hands `/mcp` to `transport`. A request to `/mcp` must use a method the transport
 * serves, and its Host and Origin headers must not name a host other than this server: a web page
 * reaches a server on localhost through DNS rebinding with its own host in those headers.
 */
export function httpRequestListener(transport: McpHttpTransport, options: CliOptions): RequestListener {
  const allowedHostnames = mcpAllowedHostnames(options.host);

  return (request, response) => {
    void handleRequest(transport, allowedHostnames, request, response, options);
  };
}

/**
 * Serves `server` over stdin and stdout until stdin ends and every request read from it has been
 * answered, or until the transport closes because stdout failed.
 */
export const serveStdio = Effect.fnUntraced(function* (
  server: McpServer,
  stdin: Readable = process.stdin,
  stdout: Writable = process.stdout,
) {
  const transport = new DrainingStdioTransport(stdin, stdout);

  yield* connect(server, transport);
  yield* Deferred.await(transport.drained);
});

/** Connects `server` to `transport` until the scope closes. Closing the server closes the transport. */
function connect(server: McpServer, transport: Transport) {
  return Effect.acquireRelease(
    Effect.promise(() => server.connect(transport)),
    () => Effect.promise(() => server.close()),
  );
}

function listenHttp(httpServer: Server, options: CliOptions): Effect.Effect<Server, Error> {
  return Effect.callback<Server, Error>((resume) => {
    httpServer.once("error", (error) => resume(Effect.fail(error)));
    httpServer.listen(options.port, options.host, () => resume(Effect.succeed(httpServer)));
  });
}

function closeHttp(httpServer: Server): Effect.Effect<void> {
  return Effect.callback<void>((resume) => {
    httpServer.close(() => resume(Effect.void));
    // close() waits for open connections to end, and a client may hold an SSE stream open for good.
    httpServer.closeAllConnections();
  });
}

async function handleRequest(
  transport: McpHttpTransport,
  allowedHostnames: Array<string>,
  request: IncomingMessage,
  response: ServerResponse,
  options: CliOptions,
): Promise<void> {
  // The Host header comes from the client and may not form a URL with the request target.
  const url = URL.parse(request.url ?? "/", `http://${request.headers.host ?? options.host}`);
  const routeInfo = getHttpRouteInfo(request.method ?? "GET", url);

  try {
    if (url === null) {
      response.statusCode = 400;
      response.end("Bad Request");
      recordMcpHttpResponse({ ...routeInfo, statusCode: 400 });
      return;
    }

    if (routeInfo.route === "/health") {
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({ status: "ok", transport: "http" }));
      recordMcpHttpResponse({ ...routeInfo, statusCode: 200 });
      return;
    }

    if (routeInfo.route === "unmatched") {
      response.statusCode = 404;
      response.end("Not Found");
      recordMcpHttpResponse({ ...routeInfo, statusCode: 404 });
      return;
    }

    const refusal = refuseMcpRequest(request, allowedHostnames);
    if (refusal !== undefined) {
      writeRefusal(response, refusal);
      recordMcpHttpResponse({ ...routeInfo, statusCode: refusal.status });
      return;
    }

    const webResponse = await transport.handleRequest(toWebRequest(request, url));
    await writeWebResponse(webResponse, response);
    recordMcpHttpResponse({ ...routeInfo, statusCode: webResponse.status });
  } catch (error) {
    // The error's message can name files or hosts, so the client gets a reference to the log record.
    const reference = crypto.randomUUID();
    const statusCode = response.headersSent ? response.statusCode : 500;

    if (response.headersSent || response.destroyed) {
      // Too late for a 500: the client sees the response, or the connection, end early.
      response.destroy();
    } else {
      response.statusCode = 500;
      response.setHeader("content-type", "application/json");
      response.end(
        JSON.stringify({
          error: `Unexpected server failure (reference ${reference}). See the server logs for details.`,
        }),
      );
    }

    recordMcpHttpResponse({ ...routeInfo, statusCode });
    logger.error("mcp_http_request_failed", () => ({
      cause: Cause.pretty(Cause.die(error)),
      error: {
        type: error instanceof Error ? error.name : "_OTHER",
      },
      http: {
        route: routeInfo.route,
      },
      reference,
    }));
  }
}

/** Why the listener answers a request to `/mcp` itself instead of handing it to the transport. */
type McpRefusal = { readonly message: string; readonly status: 403 | 405 };

function refuseMcpRequest(request: IncomingMessage, allowedHostnames: Array<string>): McpRefusal | undefined {
  const host = validateHostHeader(request.headers.host, allowedHostnames);
  if (!host.ok) {
    return { message: host.message, status: 403 };
  }

  const { origin } = request.headers;
  if (origin !== undefined && !allowedHostnames.includes(URL.parse(origin)?.hostname ?? "")) {
    return { message: "Invalid Origin header.", status: 403 };
  }

  // Answered here rather than by the transport, which answers 405 too, because `new Request` throws
  // for some of these methods, such as TRACE.
  if (!MCP_HTTP_METHODS.includes(request.method ?? "GET")) {
    return { message: "Method not allowed.", status: 405 };
  }

  return undefined;
}

/** Writes `refusal` as the transport writes its own refusals: a JSON-RPC error without an ID. */
function writeRefusal(response: ServerResponse, refusal: McpRefusal): void {
  response.statusCode = refusal.status;

  if (refusal.status === 405) {
    response.setHeader("allow", MCP_HTTP_METHODS.join(", "));
  }

  response.setHeader("content-type", "application/json");
  response.end(
    JSON.stringify({ error: { code: JSON_RPC_SERVER_ERROR, message: refusal.message }, id: null, jsonrpc: "2.0" }),
  );
}

/**
 * The hostnames `/mcp` accepts in the Host and Origin headers: the loopback names, and the address the
 * server listens on unless that is every interface.
 */
function mcpAllowedHostnames(listenHost: string): Array<string> {
  const hostnames = localhostAllowedHostnames();
  // A bare IPv6 address needs brackets to form a URL. URL then normalizes the hostname the way
  // validateHostHeader normalizes the one in the Host header.
  const authority = listenHost.includes(":") && !listenHost.startsWith("[") ? `[${listenHost}]` : listenHost;
  const hostname = URL.parse(`http://${authority}`)?.hostname;

  if (hostname !== undefined && !WILDCARD_HOSTNAMES.has(hostname) && !hostnames.includes(hostname)) {
    hostnames.push(hostname);
  }

  return hostnames;
}

function getHttpRouteInfo(method: string, url: URL | null): { method: string; route: string; routeGroup: string } {
  if (url?.pathname === "/health") {
    return { method, route: "/health", routeGroup: "health" };
  }

  if (url?.pathname === "/mcp") {
    return { method, route: "/mcp", routeGroup: "mcp" };
  }

  return { method, route: "unmatched", routeGroup: "unmatched" };
}

function toWebRequest(request: IncomingMessage, url: URL): Request {
  const headers = new Headers();

  for (const [key, value] of Object.entries(request.headers)) {
    if (Array.isArray(value)) {
      for (const headerValue of value) {
        headers.append(key, headerValue);
      }
      continue;
    }

    if (typeof value === "string") {
      headers.set(key, value);
    }
  }

  const method = request.method ?? "GET";
  const hasBody = method !== "GET" && method !== "HEAD";
  const init: RequestInit & { duplex?: "half" } = {
    headers,
    method,
  };

  if (hasBody) {
    init.body = Readable.toWeb(request);
    init.duplex = "half";
  }

  return new Request(url, init);
}

async function writeWebResponse(response: Response, nodeResponse: ServerResponse): Promise<void> {
  nodeResponse.statusCode = response.status;
  nodeResponse.statusMessage = response.statusText;

  for (const [key, value] of response.headers.entries()) {
    nodeResponse.setHeader(key, value);
  }

  const { body } = response;
  if (!body) {
    nodeResponse.end();
    return;
  }

  try {
    // Unlike `pipe`, pipeline turns a failing body into a rejection instead of an unhandled stream
    // error, which would crash the process, and stops both streams when either side stops.
    await pipeline(Readable.fromWeb(body), nodeResponse);
  } catch (error) {
    if (!isClosedConnection(error)) {
      throw error;
    }
  }
}

/** Whether `error` means the connection closed before the response ended: the client left. */
function isClosedConnection(error: unknown): boolean {
  return (
    Predicate.hasProperty(error, "code") &&
    // Closed while the body was streaming, or before pipeline started.
    (error.code === "ERR_STREAM_PREMATURE_CLOSE" || error.code === "ERR_STREAM_UNABLE_TO_PIPE")
  );
}

/**
 * StdioServerTransport that also tells when it may close: `drained` completes once stdin has ended
 * and every request read from it has been answered (or cancelled), or once the transport has closed
 * because stdout failed. The SDK transport does not watch for the end of stdin, and closing the server
 * drops the responses of requests still running.
 */
class DrainingStdioTransport implements Transport {
  readonly drained = Deferred.makeUnsafe<void>();
  onclose?: () => void;
  onerror?: (error: Error) => void;
  onmessage?: <T extends JSONRPCMessage>(message: T, extra?: MessageExtraInfo) => void;
  readonly #inner: StdioServerTransport;
  readonly #stdin: Readable;
  readonly #unanswered = new Set<RequestId>();
  #stdinEnded = false;

  constructor(stdin: Readable, stdout: Writable) {
    this.#inner = new StdioServerTransport(stdin, stdout);
    this.#stdin = stdin;
  }

  async start(): Promise<void> {
    this.#inner.onmessage = (message) => {
      if (isJSONRPCRequest(message)) {
        this.#unanswered.add(message.id);
      } else {
        this.#settle(cancelledRequestId(message));
      }

      this.onmessage?.(message);
    };
    this.#inner.onerror = (error) => {
      this.onerror?.(error);
    };
    this.#inner.onclose = () => {
      Deferred.doneUnsafe(this.drained, Effect.void);
      this.onclose?.();
    };

    const onStdinEnd = (): void => {
      this.#stdinEnded = true;
      this.#completeIfDrained();
    };
    this.#stdin.once("end", onStdinEnd);
    this.#stdin.once("close", onStdinEnd);

    await this.#inner.start();
  }

  async send(message: JSONRPCMessage): Promise<void> {
    try {
      await this.#inner.send(message);
    } finally {
      if (isJSONRPCResultResponse(message) || isJSONRPCErrorResponse(message)) {
        this.#settle(message.id);
      }
    }
  }

  close(): Promise<void> {
    return this.#inner.close();
  }

  #settle(requestId: RequestId | undefined): void {
    if (requestId !== undefined && this.#unanswered.delete(requestId)) {
      this.#completeIfDrained();
    }
  }

  #completeIfDrained(): void {
    if (this.#stdinEnded && this.#unanswered.size === 0) {
      Deferred.doneUnsafe(this.drained, Effect.void);
    }
  }
}

/** The request a `notifications/cancelled` message cancels, if the SDK will not answer it. */
function cancelledRequestId(message: JSONRPCMessage): RequestId | undefined {
  if (!isJSONRPCNotification(message) || message.method !== "notifications/cancelled") {
    return undefined;
  }

  const requestId = message.params?.requestId;

  // The SDK ignores a cancellation whose request ID is falsy (0 or ""), so that request is answered.
  return (Predicate.isString(requestId) || Predicate.isNumber(requestId)) && requestId ? requestId : undefined;
}
