#!/usr/bin/env node

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getLogger, initializeLogger } from "@memora/core/logger";
import {
  createJobRunRepository,
  createMemoryArtifactRepository,
  createMemoryChunkRepository,
  createMemoryChunkVectorRepository,
  createMemoryConflictRepository,
  createMemoryRepository,
  createSkillRepository,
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

  const jobId = resolveJobId(process.argv, process.env);
  const jobLimit = resolveJobLimit(process.env);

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
        memoryConflicts: createMemoryConflictRepository(connection),
        skills: createSkillRepository(connection),
      },
    });

    if (jobId) {
      const result = await services.runJob(jobId);
      logger.info(`Worker job ${result.job.id} finished with status ${result.job.status}`);
      return;
    }

    const result = await services.runQueuedJobs({ limit: jobLimit });
    logger.info(`Worker processed ${result.jobsRun} queued job(s).`);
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
    async writeArtifactText(input) {
      const artifactPath = path.isAbsolute(input.rawTextPath)
        ? input.rawTextPath
        : path.resolve(rootDirectory, input.rawTextPath);

      await mkdir(path.dirname(artifactPath), { recursive: true });
      await writeFile(artifactPath, input.text, "utf8");
    },
  };
}

function resolveJobId(argv: string[], environment: NodeJS.ProcessEnv): string | undefined {
  const positionalJobId = argv[2] && argv[2] !== "--queue" ? argv[2] : undefined;
  return positionalJobId ?? environment.MEMORA_WORKER_JOB_ID;
}

function resolveJobLimit(environment: NodeJS.ProcessEnv): number {
  const rawLimit = environment.MEMORA_WORKER_JOB_LIMIT;
  if (!rawLimit) {
    return 1;
  }

  const limit = Number(rawLimit);
  if (!Number.isInteger(limit) || limit <= 0) {
    throw new Error("MEMORA_WORKER_JOB_LIMIT must be a positive integer.");
  }

  return limit;
}

function isMainModule(moduleUrl: string): boolean {
  const scriptPath = process.argv[1];

  return Boolean(scriptPath) && fileURLToPath(moduleUrl) === scriptPath;
}
