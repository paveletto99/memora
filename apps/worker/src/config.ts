import { ValidationError } from "@memora/core/domain";
import type { ObservabilityOptions } from "@memora/core/runtime";
import { Config, Effect, Option, Schema } from "effect";

const DEFAULT_SERVICE_NAME = "apps-worker";

/** The package version: tsdown replaces `process.env.npm_package_version` when it builds dist. */
export const WORKER_SERVICE_VERSION = process.env.npm_package_version ?? "0.0.0";

/** What one CLI run processes: one job by ID, or up to `limit` jobs from the queue. */
export type WorkerRun =
  | { readonly _tag: "Job"; readonly jobId: string }
  | { readonly _tag: "Queue"; readonly limit: number };

export type WorkerCliConfig = {
  /** Root directory that artifact `rawTextPath`s resolve under; paths outside it are refused. */
  readonly artifactRoot: string;
  /** SQLite database path; `@memora/db`'s default path when undefined. */
  readonly databasePath: string | undefined;
  readonly run: WorkerRun;
};

// A trimmed value, where a blank one counts as unset.
function nonBlankString(name: string): Config.Config<string> {
  return Config.schema(Schema.Trim.check(Schema.isNonEmpty()), name);
}

/**
 * The service name is OTEL_SERVICE_NAME, then MEMORA_WORKER_SERVICE_NAME, then `apps-worker`.
 * Telemetry is on unless MEMORA_WORKER_TELEMETRY_ENABLED is exactly `false`.
 */
export const workerObservabilityConfig: Config.Config<ObservabilityOptions> = Config.all({
  serviceName: nonBlankString("OTEL_SERVICE_NAME").pipe(
    Config.orElse(() => nonBlankString("MEMORA_WORKER_SERVICE_NAME")),
    Config.orElse(() => Config.succeed(DEFAULT_SERVICE_NAME)),
  ),
  serviceVersion: Config.succeed(WORKER_SERVICE_VERSION),
  telemetryEnabled: Config.String("MEMORA_WORKER_TELEMETRY_ENABLED").pipe(
    Config.map((value) => value !== "false"),
    Config.withDefault(true),
  ),
});

/** The job ID given as the first CLI argument, unless that argument is `--queue`. */
export function positionalJobId(arguments_: ReadonlyArray<string>): string | undefined {
  const [firstArgument] = arguments_;
  return firstArgument && firstArgument !== "--queue" ? firstArgument : undefined;
}

// Parsed like Number(), as before: " 10 " is 10, and "1e1" is 10.
const jobLimit = Effect.gen(function* () {
  const rawLimit = yield* Config.option(Config.String("MEMORA_WORKER_JOB_LIMIT"));
  if (Option.isNone(rawLimit)) {
    return 1;
  }

  const limit = Number(rawLimit.value);
  if (!Number.isInteger(limit) || limit <= 0) {
    return yield* new ValidationError({ message: "MEMORA_WORKER_JOB_LIMIT must be a positive integer." });
  }

  return limit;
});

/**
 * Reads the CLI's settings from its arguments and the environment. The job ID is the positional
 * argument, then MEMORA_WORKER_JOB_ID; without one the CLI runs the queue. MEMORA_WORKER_JOB_LIMIT
 * (default 1) must be a positive integer even when a job ID is given. The database path is
 * MEMORA_WORKER_DATABASE_PATH, then MEMORA_DATABASE_PATH; artifacts live under
 * MEMORA_WORKER_ARTIFACT_ROOT, else the working directory. Empty values count as unset.
 */
export const workerCliConfig = Effect.fnUntraced(function* (arguments_: ReadonlyArray<string>) {
  const environmentJobId = yield* Config.option(Config.String("MEMORA_WORKER_JOB_ID"));
  const jobId = positionalJobId(arguments_) ?? Option.getOrUndefined(environmentJobId);
  const limit = yield* jobLimit;
  const databasePath = yield* Config.option(
    Config.String("MEMORA_WORKER_DATABASE_PATH").pipe(Config.orElse(() => Config.String("MEMORA_DATABASE_PATH"))),
  );
  const artifactRoot = yield* Config.option(Config.String("MEMORA_WORKER_ARTIFACT_ROOT"));
  const run: WorkerRun = jobId === undefined ? { _tag: "Queue", limit } : { _tag: "Job", jobId };

  return {
    artifactRoot: Option.getOrElse(artifactRoot, () => process.cwd()),
    databasePath: Option.getOrUndefined(databasePath),
    run,
  } satisfies WorkerCliConfig;
});
