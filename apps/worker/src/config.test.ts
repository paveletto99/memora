import { describe, expect, it } from "@effect/vitest";
import { ConfigProvider, Effect } from "effect";
import type { Layer } from "effect";
import { positionalJobId, WORKER_SERVICE_VERSION, workerCliConfig, workerObservabilityConfig } from "./config.js";

function environment(env: Record<string, string>): Layer.Layer<never> {
  return ConfigProvider.layer(ConfigProvider.fromEnv({ env }));
}

function observabilityFor(env: Record<string, string>) {
  return workerObservabilityConfig.pipe(Effect.provide(environment(env)));
}

function cliConfigFor(env: Record<string, string>, arguments_: ReadonlyArray<string> = []) {
  return workerCliConfig(arguments_).pipe(Effect.provide(environment(env)));
}

describe("positionalJobId", () => {
  it("reads the first argument unless it is --queue or empty", () => {
    expect(positionalJobId([])).toBeUndefined();
    expect(positionalJobId(["--queue"])).toBeUndefined();
    expect(positionalJobId(["--queue", "job-1"])).toBeUndefined();
    expect(positionalJobId([""])).toBeUndefined();
    expect(positionalJobId(["job-1"])).toBe("job-1");
    expect(positionalJobId(["job-1", "job-2"])).toBe("job-1");
  });
});

describe("workerObservabilityConfig", () => {
  it.effect("prefers OTEL_SERVICE_NAME, then MEMORA_WORKER_SERVICE_NAME, then apps-worker, trimming values", () =>
    Effect.gen(function* () {
      expect((yield* observabilityFor({})).serviceName).toBe("apps-worker");
      expect((yield* observabilityFor({ MEMORA_WORKER_SERVICE_NAME: " worker-service " })).serviceName).toBe(
        "worker-service",
      );
      expect(
        (yield* observabilityFor({ MEMORA_WORKER_SERVICE_NAME: "worker-service", OTEL_SERVICE_NAME: "otel-service" }))
          .serviceName,
      ).toBe("otel-service");
      expect(
        (yield* observabilityFor({ MEMORA_WORKER_SERVICE_NAME: "worker-service", OTEL_SERVICE_NAME: "   " }))
          .serviceName,
      ).toBe("worker-service");
      expect((yield* observabilityFor({ MEMORA_WORKER_SERVICE_NAME: " ", OTEL_SERVICE_NAME: "" })).serviceName).toBe(
        "apps-worker",
      );
    }),
  );

  it.effect("turns telemetry off only for exactly false", () =>
    Effect.gen(function* () {
      expect((yield* observabilityFor({})).telemetryEnabled).toBe(true);
      expect((yield* observabilityFor({ MEMORA_WORKER_TELEMETRY_ENABLED: "false" })).telemetryEnabled).toBe(false);
      for (const value of ["", "true", "FALSE", " false", "0", "no"]) {
        expect((yield* observabilityFor({ MEMORA_WORKER_TELEMETRY_ENABLED: value })).telemetryEnabled).toBe(true);
      }
    }),
  );

  it.effect("reports the version built into the package, whatever npm_package_version is at run time", () =>
    Effect.gen(function* () {
      expect((yield* observabilityFor({})).serviceVersion).toBe(WORKER_SERVICE_VERSION);
      expect((yield* observabilityFor({ npm_package_version: "9.9.9" })).serviceVersion).toBe(WORKER_SERVICE_VERSION);
    }),
  );
});

describe("workerCliConfig", () => {
  it.effect("runs the positional job, then MEMORA_WORKER_JOB_ID, else the queue with the job limit", () =>
    Effect.gen(function* () {
      expect((yield* cliConfigFor({ MEMORA_WORKER_JOB_ID: "job-2" }, ["job-1"])).run).toEqual({
        _tag: "Job",
        jobId: "job-1",
      });
      expect((yield* cliConfigFor({ MEMORA_WORKER_JOB_ID: "job-2" }, ["--queue"])).run).toEqual({
        _tag: "Job",
        jobId: "job-2",
      });
      expect((yield* cliConfigFor({ MEMORA_WORKER_JOB_ID: "" })).run).toEqual({ _tag: "Queue", limit: 1 });
      expect((yield* cliConfigFor({ MEMORA_WORKER_JOB_LIMIT: "10" }, ["--queue"])).run).toEqual({
        _tag: "Queue",
        limit: 10,
      });
      expect((yield* cliConfigFor({ MEMORA_WORKER_JOB_LIMIT: " 5 " })).run).toEqual({ _tag: "Queue", limit: 5 });
      expect((yield* cliConfigFor({ MEMORA_WORKER_JOB_LIMIT: "" })).run).toEqual({ _tag: "Queue", limit: 1 });
    }),
  );

  it.effect("fails on a job limit that is not a positive integer, even when a job ID is given", () =>
    Effect.gen(function* () {
      for (const limit of ["abc", "0", "-1", "1.5", " "]) {
        for (const arguments_ of [[], ["job-1"]]) {
          const error = yield* cliConfigFor({ MEMORA_WORKER_JOB_LIMIT: limit }, arguments_).pipe(Effect.flip);

          expect(error).toMatchObject({
            _tag: "ValidationError",
            message: "MEMORA_WORKER_JOB_LIMIT must be a positive integer.",
          });
        }
      }
    }),
  );

  it.effect("prefers MEMORA_WORKER_DATABASE_PATH over MEMORA_DATABASE_PATH, counting empty values as unset", () =>
    Effect.gen(function* () {
      expect((yield* cliConfigFor({})).databasePath).toBeUndefined();
      expect((yield* cliConfigFor({ MEMORA_DATABASE_PATH: "shared.sqlite" })).databasePath).toBe("shared.sqlite");
      expect(
        (yield* cliConfigFor({ MEMORA_DATABASE_PATH: "shared.sqlite", MEMORA_WORKER_DATABASE_PATH: "worker.sqlite" }))
          .databasePath,
      ).toBe("worker.sqlite");
      expect(
        (yield* cliConfigFor({ MEMORA_DATABASE_PATH: "shared.sqlite", MEMORA_WORKER_DATABASE_PATH: "" })).databasePath,
      ).toBe("shared.sqlite");
    }),
  );

  it.effect("roots artifacts at MEMORA_WORKER_ARTIFACT_ROOT, else the working directory", () =>
    Effect.gen(function* () {
      expect((yield* cliConfigFor({})).artifactRoot).toBe(process.cwd());
      expect((yield* cliConfigFor({ MEMORA_WORKER_ARTIFACT_ROOT: "" })).artifactRoot).toBe(process.cwd());
      expect((yield* cliConfigFor({ MEMORA_WORKER_ARTIFACT_ROOT: "/srv/artifacts" })).artifactRoot).toBe(
        "/srv/artifacts",
      );
    }),
  );
});
