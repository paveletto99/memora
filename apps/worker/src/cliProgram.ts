import type { MemoraError } from "@memora/core/domain";
import { logFailures, observabilityLayer, withLogCategory } from "@memora/core/runtime";
import { DatabaseConnection, Repositories } from "@memora/db";
import type { PersistenceError } from "@memora/db";
import { defaultEmbeddingProviderLayer } from "@memora/retrieval";
import { Effect, Layer } from "effect";
import type { Config } from "effect";
import { ArtifactTextStorage } from "./artifactTextStorage.js";
import { workerCliConfig, workerObservabilityConfig } from "./config.js";
import type { WorkerCliConfig, WorkerRun } from "./config.js";
import { unwrapInfrastructureErrors } from "./errors.js";
import type { ConflictDetectionError, UnsupportedJobTypeError } from "./errors.js";
import { MemoraWorker } from "./worker.js";
import type { WorkerJobError } from "./worker.js";

export type WorkerCliError = Config.ConfigError | MemoraError | ConflictDetectionError | UnsupportedJobTypeError;

/** The worker over the configured SQLite database, which closes when the layer is released. */
export function workerCliLayer(config: WorkerCliConfig): Layer.Layer<MemoraWorker, PersistenceError> {
  return MemoraWorker.layer.pipe(
    Layer.provide(
      Layer.mergeAll(
        Repositories.layer.pipe(Layer.provide(DatabaseConnection.layer({ databasePath: config.databasePath }))),
        ArtifactTextStorage.fileSystemLayer(config.artifactRoot),
        defaultEmbeddingProviderLayer,
      ),
    ),
  );
}

/** Runs one job or the queue and returns the line the CLI logs about it. */
export function runWorker(run: WorkerRun): Effect.Effect<string, WorkerJobError, MemoraWorker> {
  return Effect.flatMap(MemoraWorker, (worker) =>
    run._tag === "Job"
      ? Effect.map(worker.runJob(run.jobId), ({ job }) => `Worker job ${job.id} finished with status ${job.status}`)
      : Effect.map(
          worker.runQueuedJobs({ limit: run.limit }),
          ({ jobsRun }) => `Worker processed ${jobsRun} queued job(s).`,
        ),
  );
}

/**
 * Reads the settings, validates them before opening the database, runs the worker, and logs the
 * result. The database closes before the result is logged.
 */
export const runWorkerCli = Effect.fnUntraced(function* (arguments_: ReadonlyArray<string>) {
  const config = yield* workerCliConfig(arguments_);
  const result = yield* runWorker(config.run).pipe(Effect.provide(workerCliLayer(config)));

  // Logged outside every span, so the record has no trace properties: `memora-verify.mjs compare`
  // (scripts/verify) diffs this line byte for byte between runs.
  yield* Effect.logInfo(result);
});

const workerObservabilityLayer = Layer.unwrap(Effect.map(workerObservabilityConfig, observabilityLayer));

/** The program cli.ts runs: logs go to `memora.worker.entrypoint`, and a failure logs its message. */
export function workerCliProgram(arguments_: ReadonlyArray<string>): Effect.Effect<void, WorkerCliError> {
  return runWorkerCli(arguments_).pipe(
    unwrapInfrastructureErrors,
    logFailures,
    withLogCategory("worker.entrypoint"),
    Effect.provide(workerObservabilityLayer),
  );
}
