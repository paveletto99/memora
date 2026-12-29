import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "@effect/vitest";
import {
  applyMigrations,
  createDatabaseRepositories,
  DatabaseConnection,
  openSQLiteConnection,
  Repositories,
  toEffectRepositories,
} from "@memora/db";
import type {
  MemoryChunkVectorRepository,
  PersistedMemoryArtifact,
  PersistenceError,
  RepositoriesShape,
} from "@memora/db";
import { defaultEmbeddingProviderLayer } from "@memora/retrieval";
import { metrics } from "@opentelemetry/api";
import {
  AggregationTemporality,
  InMemoryMetricExporter,
  MeterProvider,
  PeriodicExportingMetricReader,
} from "@opentelemetry/sdk-metrics";
import type { MetricData } from "@opentelemetry/sdk-metrics";
import { Cause, Effect, Exit, Layer, Predicate } from "effect";
import { TestClock } from "effect/testing";
import { ArtifactTextStorage } from "./artifactTextStorage.js";
import type { ArtifactTextStorageShape } from "./artifactTextStorage.js";
import { createQueuedJobRun, MemoraWorker } from "./worker.js";

const NOW = "2026-05-28T12:00:00.000Z";
const TIMESTAMP = "2026-05-28T10:00:00.000Z";

// A migrated database file in a temporary directory that is removed when the test's scope closes.
const migratedDatabasePath = Effect.gen(function* () {
  const directory = yield* Effect.acquireRelease(
    Effect.promise(() => mkdtemp(join(tmpdir(), "memora-worker-"))),
    (path) => Effect.promise(() => rm(path, { force: true, recursive: true })),
  );
  const databasePath = join(directory, "memora.sqlite");
  yield* Effect.promise(() => applyMigrations({ databasePath }));

  return databasePath;
});

// The worker over the database's repositories, as the CLI builds it, plus the repositories to seed
// and inspect jobs with.
function workerOver(
  databasePath: string,
  readArtifactText: ArtifactTextStorageShape["readArtifactText"],
): Layer.Layer<MemoraWorker | Repositories, PersistenceError> {
  return MemoraWorker.layer.pipe(
    Layer.provideMerge(Repositories.layer),
    Layer.provide(
      Layer.mergeAll(
        DatabaseConnection.layer({ databasePath }),
        Layer.succeed(ArtifactTextStorage, ArtifactTextStorage.of({ readArtifactText })),
        defaultEmbeddingProviderLayer,
      ),
    ),
  );
}

const seedExtractionJob = Effect.fnUntraced(function* (repositories: RepositoriesShape, artifactId: string) {
  yield* repositories.memoryArtifacts.createMemoryArtifact({
    createdAt: TIMESTAMP,
    createdBy: "user-1",
    id: artifactId,
    rawTextPath: `artifacts/${artifactId}.md`,
    sourceType: "llm_thread",
    suggestedVisibility: "team",
    teamId: "team-1",
    title: "Extraction source",
    updatedAt: TIMESTAMP,
  });

  return yield* repositories.jobRuns.createJobRun(
    createQueuedJobRun({
      id: `job-${artifactId}`,
      queuedAt: TIMESTAMP,
      sourceArtifactId: artifactId,
      teamId: "team-1",
      type: "memory_candidate_extraction",
    }),
  );
});

const unusedArtifactText = (artifact: PersistedMemoryArtifact) => Effect.die(`unexpected read of ${artifact.id}`);

// A MeterProvider registered as the global one for the test's scope. `collect` exports what was
// recorded so far.
const inMemoryMeterProvider = Effect.acquireRelease(
  Effect.sync(() => {
    const exporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
    const provider = new MeterProvider({
      readers: [new PeriodicExportingMetricReader({ exporter, exportIntervalMillis: 60_000 })],
    });
    metrics.setGlobalMeterProvider(provider);

    const collect: Effect.Effect<Array<MetricData>> = Effect.promise(() => provider.forceFlush()).pipe(
      Effect.map(() =>
        exporter
          .getMetrics()
          .flatMap((resourceMetrics) => resourceMetrics.scopeMetrics)
          .flatMap((scopeMetrics) => scopeMetrics.metrics),
      ),
    );

    return { collect, provider };
  }),
  ({ provider }) =>
    Effect.promise(() => {
      metrics.disable();
      return provider.shutdown();
    }),
);

function dataPointsOf(collected: ReadonlyArray<MetricData>, name: string) {
  return collected.find((metric) => metric.descriptor.name === name)?.dataPoints ?? [];
}

describe("MemoraWorker.runJob", () => {
  it.effect("records a handler failure's message and name on the failed job and returns the failure", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(Date.parse(NOW));
      const databasePath = yield* migratedDatabasePath;

      yield* Effect.gen(function* () {
        const repositories = yield* Repositories;
        const worker = yield* MemoraWorker;
        const payload = { rawText: "Decision: keep payloads on failure.", sourceType: "llm_thread", title: "  " };
        yield* repositories.jobRuns.createJobRun({
          ...createQueuedJobRun({
            id: "job-ingest",
            queuedAt: TIMESTAMP,
            teamId: "team-1",
            type: "artifact_ingestion",
          }),
          metadata: payload,
        });

        const error = yield* worker.runJob("job-ingest").pipe(Effect.flip);

        expect(error).toMatchObject({ _tag: "ValidationError", message: "metadata.title must be a non-empty string." });
        expect(yield* repositories.jobRuns.getJobRunById("job-ingest")).toMatchObject({
          attempts: 1,
          errorMessage: "metadata.title must be a non-empty string.",
          finishedAt: NOW,
          metadata: { ...payload, errorName: "ValidationError" },
          startedAt: NOW,
          status: "failed",
        });
      }).pipe(Effect.provide(workerOver(databasePath, unusedArtifactText)));
    }),
  );

  it.effect("counts and times each succeeded and failed job by type and status", () =>
    Effect.gen(function* () {
      const meterProvider = yield* inMemoryMeterProvider;
      const databasePath = yield* migratedDatabasePath;

      yield* Effect.gen(function* () {
        const repositories = yield* Repositories;
        const worker = yield* MemoraWorker;
        yield* repositories.jobRuns.createJobRun({
          ...createQueuedJobRun({
            id: "job-evaluate",
            queuedAt: TIMESTAMP,
            teamId: "team-1",
            type: "retrieval_evaluation",
          }),
          metadata: { relevantIds: ["memory-1"], results: [{ id: "memory-1" }] },
        });
        yield* repositories.jobRuns.createJobRun({
          ...createQueuedJobRun({
            id: "job-ingest",
            queuedAt: TIMESTAMP,
            teamId: "team-1",
            type: "artifact_ingestion",
          }),
          metadata: { rawText: "Decision: count failed jobs.", sourceType: "llm_thread", title: "  " },
        });

        yield* worker.runJob("job-evaluate");
        yield* worker.runJob("job-ingest").pipe(Effect.flip);
        // A job that already succeeded is returned without running again, so it is not counted twice.
        yield* worker.runJob("job-evaluate");
      }).pipe(Effect.provide(workerOver(databasePath, unusedArtifactText)));

      const collected = yield* meterProvider.collect;
      const evaluated = { "worker.job.status": "succeeded", "worker.job.type": "retrieval_evaluation" };
      const ingested = { "worker.job.status": "failed", "worker.job.type": "artifact_ingestion" };
      expect(
        dataPointsOf(collected, "worker.job.runs").map(({ attributes, value }) => ({ attributes, value })),
      ).toEqual(
        expect.arrayContaining([
          { attributes: evaluated, value: 1 },
          { attributes: ingested, value: 1 },
        ]),
      );
      expect(dataPointsOf(collected, "worker.job.runs")).toHaveLength(2);
      expect(
        dataPointsOf(collected, "worker.job.duration").map(({ attributes, value }) => ({
          attributes,
          count: Predicate.isObject(value) ? value.count : undefined,
        })),
      ).toEqual(
        expect.arrayContaining([
          { attributes: evaluated, count: 1 },
          { attributes: ingested, count: 1 },
        ]),
      );
    }),
  );

  it.effect("records a defect in a handler the same way and returns the defect", () =>
    Effect.gen(function* () {
      const databasePath = yield* migratedDatabasePath;
      const typeError = new TypeError("artifact text is not a string");
      const readArtifactText = (artifact: PersistedMemoryArtifact) =>
        artifact.id === "artifact-type-error" ? Effect.die(typeError) : Effect.die("artifact store crashed");

      yield* Effect.gen(function* () {
        const repositories = yield* Repositories;
        const worker = yield* MemoraWorker;
        const errorJob = yield* seedExtractionJob(repositories, "artifact-type-error");
        const valueJob = yield* seedExtractionJob(repositories, "artifact-string-defect");

        const errorExit = yield* Effect.exit(worker.runJob(errorJob.id));
        const valueExit = yield* Effect.exit(worker.runJob(valueJob.id));

        expect(Exit.isFailure(errorExit) && Cause.hasDies(errorExit.cause)).toBe(true);
        expect(Exit.isFailure(errorExit) && Cause.squash(errorExit.cause)).toBe(typeError);
        expect(yield* repositories.jobRuns.getJobRunById(errorJob.id)).toMatchObject({
          attempts: 1,
          errorMessage: "artifact text is not a string",
          metadata: { errorName: "TypeError" },
          status: "failed",
        });
        expect(Exit.isFailure(valueExit) && Cause.squash(valueExit.cause)).toBe("artifact store crashed");
        expect(yield* repositories.jobRuns.getJobRunById(valueJob.id)).toMatchObject({
          attempts: 1,
          errorMessage: "artifact store crashed",
          metadata: { errorName: "UnknownError" },
          status: "failed",
        });
      }).pipe(Effect.provide(workerOver(databasePath, readArtifactText)));
    }),
  );

  it.effect("records what a repository threw, not the PersistenceError wrapping it", () =>
    Effect.gen(function* () {
      const databasePath = yield* migratedDatabasePath;
      const connection = yield* Effect.acquireRelease(
        Effect.promise(() => openSQLiteConnection({ databasePath })),
        (openConnection) => Effect.sync(() => openConnection.close()),
      );
      const repositories = createDatabaseRepositories(connection);
      const readOnlyVectors: MemoryChunkVectorRepository = {
        deleteMemoryChunkVectorsByChunkIds() {},
        searchMemoryChunksVector: () => [],
        upsertMemoryChunkVectors() {
          throw new RangeError("vector index is read-only");
        },
      };
      repositories.memories.createMemory({
        body: "Index approved memory after chunking.",
        createdAt: TIMESTAMP,
        createdBy: "user-1",
        id: "memory-1",
        status: "approved",
        summary: "Index after chunking.",
        teamId: "team-1",
        title: "Index after chunking",
        type: "procedure",
        updatedAt: TIMESTAMP,
        visibility: "team",
      });
      repositories.memoryChunks.createMemoryChunks([
        {
          chunkIndex: 0,
          chunkText: "Index approved memory after chunking.",
          createdAt: TIMESTAMP,
          id: "memory-1:chunk:0",
          memoryId: "memory-1",
          memoryStatus: "approved",
          memoryType: "procedure",
          teamId: "team-1",
          updatedAt: TIMESTAMP,
        },
      ]);
      const job = repositories.jobRuns.createJobRun(
        createQueuedJobRun({
          id: "job-vectors",
          memoryId: "memory-1",
          queuedAt: TIMESTAMP,
          teamId: "team-1",
          type: "vector_indexing",
        }),
      );
      const worker = yield* MemoraWorker.pipe(
        Effect.provide(
          MemoraWorker.layerFromRepositories(
            toEffectRepositories({ ...repositories, memoryChunkVectors: readOnlyVectors }),
          ).pipe(
            Layer.provide(
              Layer.mergeAll(
                Layer.succeed(ArtifactTextStorage, ArtifactTextStorage.of({ readArtifactText: unusedArtifactText })),
                defaultEmbeddingProviderLayer,
              ),
            ),
          ),
        ),
      );

      const error = yield* worker.runJob(job.id).pipe(Effect.flip);

      expect(error).toMatchObject({
        _tag: "PersistenceError",
        operation: "MemoryChunkVectorRepository.upsertMemoryChunkVectors",
      });
      expect(repositories.jobRuns.getJobRunById(job.id)).toMatchObject({
        attempts: 1,
        errorMessage: "vector index is read-only",
        metadata: { errorName: "RangeError" },
        status: "failed",
      });
    }),
  );
});

describe("MemoraWorker.evaluateRetrieval", () => {
  it.effect("fails with the ValidationError that evaluateRetrievalRanking throws for an invalid k", () =>
    Effect.gen(function* () {
      const databasePath = yield* migratedDatabasePath;

      const error = yield* Effect.flatMap(MemoraWorker, (worker) =>
        worker.evaluateRetrieval({ k: 0, relevantIds: ["memory-1"], results: [{ id: "memory-1" }] }),
      ).pipe(Effect.provide(workerOver(databasePath, unusedArtifactText)), Effect.flip);

      expect(error).toMatchObject({ _tag: "ValidationError", message: "k must be a positive integer." });
    }),
  );
});
