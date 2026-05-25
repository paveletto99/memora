#!/usr/bin/env node

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { Readable } from "node:stream";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";
import { pathToFileURL } from "node:url";

import { getLogger, initializeLogger } from "@memora/core/logger";
import { StdioServerTransport, WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/server";

import { createMcpServer } from "./server.js";

export * from "./server.js";

const logger = getLogger(["runtime", "entrypoint"]);

type TransportMode = "http" | "stdio";

type CliOptions = {
  host: string;
  mode: TransportMode;
  port: number;
};

const DEFAULT_HOST = process.env.HOST ?? "127.0.0.1";
const DEFAULT_PORT = Number.parseInt(process.env.PORT ?? "5173", 10);

function parseCliOptions(argv: string[]): CliOptions {
  const options: CliOptions = {
    host: DEFAULT_HOST,
    mode: process.env.MEMORA_MCP_TRANSPORT === "http" ? "http" : "stdio",
    port: Number.isNaN(DEFAULT_PORT) ? 3000 : DEFAULT_PORT,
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

function toWebRequest(request: IncomingMessage): Request {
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

  const url = new URL(request.url ?? "/", `http://${request.headers.host ?? DEFAULT_HOST}`);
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
  nodeResponse.statusCode = response.status;
  nodeResponse.statusMessage = response.statusText;

  for (const [key, value] of response.headers.entries()) {
    nodeResponse.setHeader(key, value);
  }

  if (!response.body) {
    nodeResponse.end();
    return;
  }

  await new Promise<void>((resolve, reject) => {
    Readable.fromWeb(response.body as unknown as NodeReadableStream).pipe(nodeResponse);
    nodeResponse.on("finish", resolve);
    nodeResponse.on("error", reject);
  });
}

async function startHttpServer(
  server: Awaited<ReturnType<typeof createMcpServer>>["server"],
  options: CliOptions,
): Promise<void> {
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: () => crypto.randomUUID(),
  });

  await server.connect(transport);

  const httpServer = createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? "/", `http://${request.headers.host ?? options.host}`);

      if (url.pathname === "/health") {
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({ status: "ok", transport: "http" }));
        return;
      }

      if (url.pathname !== "/mcp") {
        response.statusCode = 404;
        response.end("Not Found");
        return;
      }

      const webResponse = await transport.handleRequest(toWebRequest(request));
      await writeWebResponse(webResponse, response);
    } catch (error) {
      response.statusCode = 500;
      response.setHeader("content-type", "application/json");
      response.end(
        JSON.stringify({
          error: error instanceof Error ? error.message : "Unknown error",
        }),
      );
    }
  });

  await new Promise<void>((resolve, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(options.port, options.host, () => {
      logger.info(`memora MCP HTTP server listening on http://${options.host}:${options.port}/mcp`);
      resolve();
    });
  });
}

async function main() {
  await initializeLogger();

  const options = parseCliOptions(process.argv.slice(2));
  const runtime = await createMcpServer();
  const { server } = runtime;

  if (options.mode === "http") {
    await startHttpServer(server, options);
    return;
  }

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

const isEntrypoint = typeof process.argv[1] === "string" && pathToFileURL(process.argv[1]).href === import.meta.url;

if (isEntrypoint) {
  main().catch(async (error) => {
    try {
      await initializeLogger();
      logger.error(error instanceof Error ? error.message : String(error), {
        extra: error instanceof Error ? { errorName: error.name, stack: error.stack } : undefined,
      });
    } catch {
      console.error(error);
    }

    process.exitCode = 1;
  });
}
