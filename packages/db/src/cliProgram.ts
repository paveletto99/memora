import { ValidationError } from "@memora/core/domain";
import { observabilityLayer, withLogCategory } from "@memora/core/runtime";
import { Cause, Config, Effect, Layer, Option, Predicate } from "effect";
import type { MigrationError } from "./errors.js";
import { applyMigrationsEffect, DEFAULT_DATABASE_PATH, validateMigrationsEffect } from "./migrations.js";

export type CliCommand = "migrate" | "validate";

export type CliOptions = {
  command: CliCommand;
  databasePath?: string;
  dryRun: boolean;
};

export type CliError = Config.ConfigError | MigrationError | ValidationError;

export function parseCliArguments(arguments_: ReadonlyArray<string>): CliOptions {
  const options: CliOptions = {
    command: "migrate",
    dryRun: false,
  };

  let index = 0;

  if (arguments_[0] === "migrate" || arguments_[0] === "validate") {
    options.command = arguments_[0];
    index = 1;
  }

  for (; index < arguments_.length; index += 1) {
    const argument = arguments_[index];

    if (argument === "--dry-run") {
      options.dryRun = true;
      continue;
    }

    if ((argument === "--database" || argument === "--db") && arguments_[index + 1]) {
      options.databasePath = arguments_[index + 1];
      index += 1;
      continue;
    }

    if (argument.startsWith("--database=")) {
      options.databasePath = argument.slice("--database=".length);
    }
  }

  return options;
}

/**
 * The --database flag wins over MEMORA_DB_DATABASE_PATH, where an empty value counts as unset. With
 * neither, migrate cannot run.
 */
export const resolveMigrationDatabasePath = Effect.fnUntraced(function* (databasePathFlag: string | undefined) {
  if (databasePathFlag !== undefined) {
    return databasePathFlag;
  }

  const environmentDatabasePath = yield* Config.option(Config.String("MEMORA_DB_DATABASE_PATH"));

  if (Option.isNone(environmentDatabasePath)) {
    return yield* new ValidationError({ message: "MEMORA_DB_DATABASE_PATH is not set" });
  }

  return environmentDatabasePath.value;
});

/** Runs `migrate` (the default) or `validate`; only migrate needs a database path. */
export const runDbCli: (arguments_: ReadonlyArray<string>) => Effect.Effect<void, CliError> = Effect.fn("DbCli.run")(
  function* (arguments_: ReadonlyArray<string>) {
    const options = parseCliArguments(arguments_);

    if (options.command === "validate") {
      const result = yield* validateMigrationsEffect();

      yield* Effect.logInfo(`Validated ${result.validated.length} migration(s) against an in-memory database.`);

      return;
    }

    const databasePath = yield* resolveMigrationDatabasePath(options.databasePath);
    const result = yield* applyMigrationsEffect({ databasePath, dryRun: options.dryRun });

    if (options.dryRun) {
      yield* Effect.logInfo(
        `Dry run complete for ${result.databasePath}. Default database path is ${DEFAULT_DATABASE_PATH}.`,
      );
      return;
    }

    yield* Effect.logInfo(
      `Migration run complete for ${result.databasePath}. Applied ${result.applied.length} migration(s).`,
    );
  },
);

// Telemetry stays off: the CLI only writes LogTape logs, as it did before it ran on Effect.
const cliObservabilityLayer = Layer.unwrap(
  Effect.gen(function* () {
    const serviceName = yield* Config.String("MEMORA_DB_SERVICE_NAME").pipe(Config.withDefault("memora-db-cli"));
    const serviceVersion = yield* Config.String("npm_package_version").pipe(Config.withDefault("0.0.0"));

    return observabilityLayer({ serviceName, serviceVersion, telemetryEnabled: false });
  }),
);

/** The program that cli.ts runs: logs go to `memora.db.entrypoint`, and a failure logs its message. */
export function dbCliProgram(arguments_: ReadonlyArray<string>): Effect.Effect<void, CliError> {
  return runDbCli(arguments_).pipe(
    Effect.tapCause(logFailureMessage),
    withLogCategory("db.entrypoint"),
    Effect.provide(cliObservabilityLayer),
  );
}

function logFailureMessage(cause: Cause.Cause<unknown>): Effect.Effect<void> {
  if (Cause.hasInterruptsOnly(cause)) {
    return Effect.void;
  }

  const error = Cause.squash(cause);

  return Effect.logError(Predicate.isError(error) ? error.message : String(error), cause);
}
