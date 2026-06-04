#!/usr/bin/env node

import { getLogger, initializeLogger } from "@memora/core/logger";
import { config } from "dotenv";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolveWorkerServiceName, startWorkerTelemetry } from "./observability.js";
import type { ArtifactTextStore } from "./worker.js";

const logger = getLogger(["worker", "entrypoint"]);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "../../../");

config();
config({ path: path.join(rootDir, ".env") });

async function runWorkerCli(): Promise<void> {
  const serviceName = resolveWorkerServiceName();
  startWorkerTelemetry({ serviceName });
  await initializeLogger({ serviceName });

  const jobId = resolveJobId(process.argv, process.env);
  const jobLimit = resolveJobLimit(process.env);

  const [db, worker] = await Promise.all([import("@memora/db"), import("./worker.js")]);
  const connection = await db.openSQLiteConnection({
    databasePath: process.env.MEMORA_WORKER_DATABASE_PATH ?? process.env.MEMORA_DATABASE_PATH,
  });

  try {
    const services = worker.createMemoraWorkerServices({
      artifactTextStore: createFileArtifactTextStore(process.env.MEMORA_WORKER_ARTIFACT_ROOT ?? process.cwd()),
      repositories: {
        jobRuns: db.createJobRunRepository(connection),
        memories: db.createMemoryRepository(connection),
        memoryArtifacts: db.createMemoryArtifactRepository(connection),
        memoryChunks: db.createMemoryChunkRepository(connection),
        memoryChunkVectors: db.createMemoryChunkVectorRepository(connection),
        memoryConflicts: db.createMemoryConflictRepository(connection),
        skills: db.createSkillRepository(connection),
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

const isEntrypoint = typeof process.argv[1] === "string" && pathToFileURL(process.argv[1]).href === import.meta.url;

if (isEntrypoint) {
  runWorkerCli().catch(async (error) => {
    try {
      await initializeLogger({ serviceName: resolveWorkerServiceName() });
      logger.error(error instanceof Error ? error.message : String(error));
    } catch {
      console.error(error);
    }

    process.exitCode = 1;
  });
}
