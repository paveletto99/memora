#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getLogger, initializeLogger } from "@memora/core/logger";
import {
  createJobRunRepository,
  createMemoryArtifactRepository,
  createMemoryChunkRepository,
  createMemoryChunkVectorRepository,
  createMemoryRepository,
  openSQLiteConnection,
} from "@memora/db";
import { config } from "dotenv";
import { type ArtifactTextStore, createMemoraWorkerServices } from "./worker.js";

export * from "./worker.js";

const MEMORA_WORKER_SERVICE_NAME = "memora-worker";
const logger = getLogger(["worker", "entrypoint"]);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "../../../");

config();
config({ path: path.join(rootDir, ".env") });

if (isMainModule(import.meta.url)) {
  void runWorkerCli().catch(async (error) => {
    try {
      await initializeLogger({ serviceName: MEMORA_WORKER_SERVICE_NAME });
      logger.error(error instanceof Error ? error.message : String(error));
    } catch {
      console.error(error);
    }

    process.exitCode = 1;
  });
}

async function runWorkerCli(): Promise<void> {
  await initializeLogger({ serviceName: MEMORA_WORKER_SERVICE_NAME });

  const jobId = process.argv[2] ?? process.env.MEMORA_WORKER_JOB_ID;
  if (!jobId) {
    throw new Error("Provide a job ID as the first argument or set MEMORA_WORKER_JOB_ID.");
  }

  const enableVectorSearch = process.env.MEMORA_WORKER_ENABLE_VECTOR_SEARCH === "true";
  const connection = await openSQLiteConnection({
    databasePath: process.env.MEMORA_WORKER_DATABASE_PATH ?? process.env.MEMORA_DATABASE_PATH,
    enableVectorExtension: enableVectorSearch,
  });

  try {
    const services = createMemoraWorkerServices({
      artifactTextStore: createFileArtifactTextStore(process.env.MEMORA_WORKER_ARTIFACT_ROOT ?? process.cwd()),
      repositories: {
        jobRuns: createJobRunRepository(connection),
        memories: createMemoryRepository(connection),
        memoryArtifacts: createMemoryArtifactRepository(connection),
        memoryChunks: createMemoryChunkRepository(connection),
        memoryChunkVectors: enableVectorSearch ? createMemoryChunkVectorRepository(connection) : undefined,
      },
    });
    const result = await services.runJob(jobId);

    logger.info(`Worker job ${result.job.id} finished with status ${result.job.status}`);
  } finally {
    connection.close();
  }
}

function createFileArtifactTextStore(rootDirectory: string): ArtifactTextStore {
  return {
    readArtifactText(artifact) {
      const artifactPath = path.isAbsolute(artifact.rawTextPath)
        ? artifact.rawTextPath
        : path.resolve(rootDirectory, artifact.rawTextPath);

      return readFile(artifactPath, "utf8");
    },
  };
}

function isMainModule(moduleUrl: string): boolean {
  const scriptPath = process.argv[1];

  return Boolean(scriptPath) && fileURLToPath(moduleUrl) === scriptPath;
}
