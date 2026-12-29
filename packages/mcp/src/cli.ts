#!/usr/bin/env node

import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { getLogger, initializeLogger } from "@memora/core/logger";
import { config } from "dotenv";
import { recordMcpHttpResponse, resolveMcpServiceName, startMcpTelemetry } from "./observability.js";
import type { CreatedMcpServer } from "./server.js";

const rootDir = path.resolve(import.meta.dirname, "../../../");

// quiet: dotenv otherwise prints a banner on stdout, which the stdio transport reserves for JSON-RPC.
config({ quiet: true });
config({ path: path.join(rootDir, ".env"), quiet: true });

const logger = getLogger(["mcp", "entrypoint"]);

type TransportMode = "http" | "stdio";

type CliOptions = {
  host: string;
  mode: TransportMode;
  port: number;
};

function parseCliOptions(argv: Array<string>): CliOptions {
  const options: CliOptions = {
    host: process.env.MEMORA_MCP_HOST ?? "127.0.0.1",
    mode: process.env.MEMORA_MCP_TRANSPORT === "http" ? "http" : "stdio",
    port: process.env.MEMORA_MCP_PORT ? Number.parseInt(process.env.MEMORA_MCP_PORT, 10) : 5173,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];

    if (argument === "http" || argument === "--http") {
      options.mode = "http";
      continue;
    }

    if (argument === "stdio") {
      options.mode = "stdio";
      continue;
    }

    if (argument === "--transport" && argv[index + 1]) {
      const value = argv[index + 1];
      if (value === "http" || value === "stdio") {
        options.mode = value;
        index += 1;
      }
      continue;
    }

    if (argument.startsWith("--transport=")) {
      const value = argument.slice("--transport=".length);
      if (value === "http" || value === "stdio") {
        options.mode = value;
      }
      continue;
    }

    if (argument === "--port" && argv[index + 1]) {
      const value = Number.parseInt(argv[index + 1], 10);
      if (!Number.isNaN(value)) {
        options.port = value;
        index += 1;
      }
      continue;
    }

    if (argument.startsWith("--port=")) {
      const value = Number.parseInt(argument.slice("--port=".length), 10);
      if (!Number.isNaN(value)) {
        options.port = value;
      }
      continue;
    }

    if (argument === "--host" && argv[index + 1]) {
      options.host = argv[index + 1];
      index += 1;
      continue;
    }

    if (argument.startsWith("--host=")) {
      options.host = argument.slice("--host=".length);
    }
  }

  return options;
}

async function toWebRequest(request: IncomingMessage): Promise<Request> {
  const { Readable } = await import("node:stream");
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

  const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`);
  const method = request.method ?? "GET";
  const hasBody = method !== "GET" && method !== "HEAD";
  const init: RequestInit & { duplex?: "half" } = {
    headers,
    method,
  };

  if (hasBody) {
    init.body = Readable.toWeb(request) as ReadableStream;
    init.duplex = "half";
  }

  return new Request(url, init);
}

async function writeWebResponse(response: Response, nodeResponse: ServerResponse): Promise<void> {
  const { Readable } = await import("node:stream");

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

  await new Promise<void>((resolve, reject) => {
    Readable.fromWeb(body).pipe(nodeResponse);
    nodeResponse.on("finish", resolve);
    nodeResponse.on("error", reject);
  });
}

async function startHttpServer(server: CreatedMcpServer["server"], options: CliOptions): Promise<void> {
  const [{ WebStandardStreamableHTTPServerTransport }, { createServer }] = await Promise.all([
    import("@modelcontextprotocol/server"),
    import("node:http"),
  ]);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: () => crypto.randomUUID(),
  });

  await server.connect(transport);

  async function handleRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const routeInfo = getHttpRouteInfo(request, options);

    try {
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

      const webResponse = await transport.handleRequest(await toWebRequest(request));
      await writeWebResponse(webResponse, response);
      recordMcpHttpResponse({ ...routeInfo, statusCode: webResponse.status });
    } catch (error) {
      response.statusCode = 500;
      response.setHeader("content-type", "application/json");
      response.end(
        JSON.stringify({
          error: error instanceof Error ? error.message : "Unknown error",
        }),
      );
      recordMcpHttpResponse({ ...routeInfo, statusCode: 500 });
      logger.error("mcp_http_request_failed", () => ({
        error: {
          type: error instanceof Error ? error.name : "_OTHER",
        },
        http: {
          route: routeInfo.route,
        },
      }));
    }
  }

  const httpServer = createServer((request, response) => {
    void handleRequest(request, response);
  });

  await new Promise<void>((resolve, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(options.port, options.host, () => {
      logger.info(`memora MCP HTTP server listening on http://${options.host}:${options.port}/mcp`);
      resolve();
    });
  });
}

async function main(): Promise<void> {
  const options = parseCliOptions(process.argv.slice(2));
  process.env.MEMORA_MCP_TRANSPORT = options.mode;
  const serviceName = resolveMcpServiceName();

  startMcpTelemetry({ serviceName });
  await initializeLogger({ serviceName });

  const [{ StdioServerTransport }, { createMcpServer }] = await Promise.all([
    import("@modelcontextprotocol/server"),
    import("./server.js"),
  ]);
  const runtime = await createMcpServer();
  const { server } = runtime;

  if (options.mode === "http") {
    await startHttpServer(server, options);
    return;
  }

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

function getHttpRouteInfo(
  request: IncomingMessage,
  options: CliOptions,
): { method: string; route: string; routeGroup: string } {
  const url = new URL(request.url ?? "/", `http://${request.headers.host ?? options.host}`);
  const method = request.method ?? "GET";

  if (url.pathname === "/health") {
    return { method, route: "/health", routeGroup: "health" };
  }

  if (url.pathname === "/mcp") {
    return { method, route: "/mcp", routeGroup: "mcp" };
  }

  return { method, route: "unmatched", routeGroup: "unmatched" };
}

const isEntrypoint = typeof process.argv[1] === "string" && pathToFileURL(process.argv[1]).href === import.meta.url;

if (isEntrypoint) {
  main().catch(async (error: unknown) => {
    try {
      await initializeLogger({ serviceName: resolveMcpServiceName() });
      logger.error(error instanceof Error ? error.message : String(error), {
        extra: error instanceof Error ? { errorName: error.name, stack: error.stack } : undefined,
      });
    } catch {
      console.error(error);
    }

    process.exitCode = 1;
  });
}
