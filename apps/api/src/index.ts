import path from "node:path";
import { fileURLToPath } from "node:url";
import { getLogger, initializeLogger } from "@memora/core/logger";
import { config } from "dotenv";
import { MEMORA_API_SERVICE_NAME, startMemoraGraphqlServer } from "./server.js";

export * from "./server.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "../../../");

config(); // Try current directory first
config({ path: path.join(rootDir, ".env") }); // Also try root directory (fallback for shared values)

const logger = getLogger(["api", "entrypoint"]);

if (isMainModule(import.meta.url)) {
  void startMemoraGraphqlServer({
    databasePath: process.env.MEMORA_API_DATABASE_PATH ?? process.env.MEMORA_DATABASE_PATH,
    host: process.env.MEMORA_API_HOST ?? "127.0.0.1",
    port: parsePort(process.env.MEMORA_API_PORT ?? process.env.PORT, 4000),
  }).catch(async (error) => {
    try {
      await initializeLogger({ serviceName: MEMORA_API_SERVICE_NAME });
      logger.error(error instanceof Error ? error.message : String(error));
    } catch {
      console.error(error);
    }

    process.exitCode = 1;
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
