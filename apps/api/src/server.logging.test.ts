import { applyMigrations } from "@memora/db";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const { initializeLoggerMock, loggerInfoMock } = vi.hoisted(() => ({
  initializeLoggerMock: vi.fn(async () => undefined),
  loggerInfoMock: vi.fn(),
}));

vi.mock("@memora/core/logger", () => ({
  getLogger: () => ({
    info: loggerInfoMock,
  }),
  initializeLogger: initializeLoggerMock,
}));

describe("startMemoraGraphqlServer logging", () => {
  afterEach(() => {
    initializeLoggerMock.mockClear();
    loggerInfoMock.mockClear();
  });

  it("initializes the shared logger for the API runtime and emits a startup log", async () => {
    const tempDirectory = await mkdtemp(join(tmpdir(), "memora-api-logging-"));
    const databasePath = join(tempDirectory, "memora.sqlite");
    const port = await getAvailablePort();
    const host = "127.0.0.1";

    await applyMigrations({
      databasePath,
    });

    const { MEMORA_API_SERVICE_NAME, startMemoraGraphqlServer } = await import("./server.js");
    const startedServer = await startMemoraGraphqlServer({
      databasePath,
      host,
      port,
    });

    try {
      expect(initializeLoggerMock).toHaveBeenCalledWith({ serviceName: MEMORA_API_SERVICE_NAME });
      expect(loggerInfoMock).toHaveBeenCalledWith(`Memora GraphQL API listening on http://${host}:${port}/graphql`);
    } finally {
      await startedServer.close();
      await rm(tempDirectory, { force: true, recursive: true });
    }
  });
});

function getAvailablePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();

    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();

      if (!address || typeof address === "string") {
        server.close(() => {
          reject(new Error("Unable to resolve an available port for API logging test."));
        });
        return;
      }

      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }

        resolve(address.port);
      });
    });
  });
}
