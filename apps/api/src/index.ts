import { fileURLToPath } from "node:url";

import { startMemoraGraphqlServer } from "./server.js";

export * from "./server.js";

if (isMainModule(import.meta.url)) {
  void startMemoraGraphqlServer({
    databasePath: process.env.MEMORA_API_DATABASE_PATH ?? process.env.MEMORA_DATABASE_PATH,
    host: process.env.MEMORA_API_HOST ?? "127.0.0.1",
    port: parsePort(process.env.MEMORA_API_PORT ?? process.env.PORT, 4000),
  });
}

function isMainModule(moduleUrl: string): boolean {
  const scriptPath = process.argv[1];

  return Boolean(scriptPath) && fileURLToPath(moduleUrl) === scriptPath;
}

function parsePort(value: string | undefined, fallback: number): number {
  if (!value) {
    return fallback;
  }

  const parsedPort = Number.parseInt(value, 10);
  if (!Number.isInteger(parsedPort) || parsedPort <= 0) {
    throw new Error(`Invalid port value: ${value}`);
  }

  return parsedPort;
}
