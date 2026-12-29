import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "@effect/vitest";
import { applyMigrations, DatabaseConnection, Repositories } from "@memora/db";
import type { PersistenceError, RepositoriesShape } from "@memora/db";
import { Array as Arr, ConfigProvider, Effect, Layer, Logger, Predicate } from "effect";
import { runWorkerCli } from "./cliProgram.js";
import { createQueuedJobRun } from "./worker.js";

const TIMESTAMP = "2026-05-28T10:00:00.000Z";

const temporaryDirectory = Effect.acquireRelease(
  Effect.promise(() => mkdtemp(join(tmpdir(), "memora-worker-cli-"))),
  (directory) => Effect.promise(() => rm(directory, { force: true, recursive: true })),
);

function environment(env: Record<string, string>): Layer.Layer<never> {
  return ConfigProvider.layer(ConfigProvider.fromEnv({ env }));
}

function capturingLogs(lines: Array<string>): Layer.Layer<never> {
  return Logger.layer([
    Logger.make(({ message }) => {
      lines.push(Arr.ensure(message).filter(Predicate.isString).join(" "));
    }),
  ]);
}

// Seeds or inspects the database over a connection of its own, closed before the CLI opens it.
function withRepositories<A, E>(
  databasePath: string,
  use: (repositories: RepositoriesShape) => Effect.Effect<A, E>,
): Effect.Effect<A, E | PersistenceError> {
  return Effect.flatMap(Repositories, use).pipe(
    Effect.provide(Repositories.layer.pipe(Layer.provide(DatabaseConnection.layer({ databasePath })))),
  );
}

describe("runWorkerCli", () => {
  it.effect("fails on a bad job limit before opening the database", () =>
    Effect.gen(function* () {
      const databasePath = join(yield* temporaryDirectory, "memora.sqlite");

      const error = yield* runWorkerCli(["job-1"]).pipe(
        Effect.provide(environment({ MEMORA_WORKER_DATABASE_PATH: databasePath, MEMORA_WORKER_JOB_LIMIT: "0" })),
        Effect.flip,
      );

      expect(error).toMatchObject({
        _tag: "ValidationError",
        message: "MEMORA_WORKER_JOB_LIMIT must be a positive integer.",
      });
      expect(existsSync(databasePath)).toBe(false);
    }),
  );

  it.effect("runs a job or the queue against the configured database and logs the result line", () =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectory;
      const databasePath = join(directory, "memora.sqlite");
      const env = environment({ MEMORA_WORKER_ARTIFACT_ROOT: directory, MEMORA_WORKER_DATABASE_PATH: databasePath });
      yield* Effect.promise(() => applyMigrations({ databasePath }));
      yield* withRepositories(databasePath, (repositories) =>
        repositories.jobRuns.createJobRun({
          ...createQueuedJobRun({
            id: "job-eval",
            queuedAt: TIMESTAMP,
            teamId: "team-1",
            type: "retrieval_evaluation",
          }),
          metadata: { k: 2, relevantIds: ["memory-2"], results: [{ id: "memory-1" }, { id: "memory-2" }] },
        }),
      );
      const jobLines: Array<string> = [];
      const queueLines: Array<string> = [];

      yield* runWorkerCli(["job-eval"]).pipe(Effect.provide([capturingLogs(jobLines), env]));
      yield* runWorkerCli(["--queue"]).pipe(Effect.provide([capturingLogs(queueLines), env]));

      expect(jobLines).toEqual(["Worker job job-eval finished with status succeeded"]);
      expect(queueLines).toEqual(["Worker processed 0 queued job(s)."]);
    }),
  );

  it.effect("fails the run with a job's failure after recording the job as failed", () =>
    Effect.gen(function* () {
      const directory = yield* temporaryDirectory;
      const databasePath = join(directory, "memora.sqlite");
      const lines: Array<string> = [];
      yield* Effect.promise(() => applyMigrations({ databasePath }));
      yield* withRepositories(databasePath, (repositories) =>
        repositories.jobRuns.createJobRun({
          ...createQueuedJobRun({
            id: "job-ingest",
            queuedAt: TIMESTAMP,
            teamId: "team-1",
            type: "artifact_ingestion",
          }),
          metadata: { rawText: "Decision: keep the payload.", sourceType: "llm_thread" },
        }),
      );

      const error = yield* runWorkerCli([]).pipe(
        Effect.provide([
          capturingLogs(lines),
          environment({ MEMORA_WORKER_ARTIFACT_ROOT: directory, MEMORA_WORKER_DATABASE_PATH: databasePath }),
        ]),
        Effect.flip,
      );

      expect(error).toMatchObject({ _tag: "ValidationError", message: "metadata.title must be a non-empty string." });
      expect(lines).toEqual([]);
      expect(
        yield* withRepositories(databasePath, (repositories) => repositories.jobRuns.getJobRunById("job-ingest")),
      ).toMatchObject({
        attempts: 1,
        errorMessage: "metadata.title must be a non-empty string.",
        metadata: { errorName: "ValidationError" },
        status: "failed",
      });
    }),
  );
});
