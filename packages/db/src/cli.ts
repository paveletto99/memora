#!/usr/bin/env node

import { getLogger, initializeLogger } from "@memora/core/logger";
import { applyMigrations, DEFAULT_DATABASE_PATH, validateMigrations } from "./migrations.js";

const logger = getLogger(["db", "cli"]);

type CliCommand = "migrate" | "validate";

type CliOptions = {
  command: CliCommand;
  databasePath?: string;
  dryRun: boolean;
  includeOptional: boolean;
};

function parseCliOptions(arguments_: string[]): CliOptions {
  const options: CliOptions = {
    command: "migrate",
    databasePath: undefined,
    dryRun: false,
    includeOptional: false,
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

    if (argument === "--include-optional") {
      options.includeOptional = true;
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

async function main(): Promise<void> {
  await initializeLogger();

  const options = parseCliOptions(process.argv.slice(2));

  if (options.command === "validate") {
    const result = await validateMigrations({
      includeOptional: options.includeOptional,
      log: (line) => logger.info(line),
    });

    logger.info(`Validated ${result.validated.length} migration(s) against an in-memory database.`);

    if (result.skipped.length > 0) {
      logger.info(`Skipped optional migrations: ${result.skipped.join(", ")}`);
    }

    return;
  }

  const result = await applyMigrations({
    databasePath: options.databasePath,
    dryRun: options.dryRun,
    includeOptional: options.includeOptional,
    log: (line) => logger.info(line),
  });

  if (options.dryRun) {
    logger.info(`Dry run complete for ${result.databasePath}. Default database path is ${DEFAULT_DATABASE_PATH}.`);
    return;
  }

  logger.info(`Migration run complete for ${result.databasePath}. Applied ${result.applied.length} migration(s).`);
}

main().catch(async (error) => {
  try {
    await initializeLogger();
    logger.error(error instanceof Error ? error.message : String(error));
  } catch {
    console.error(error instanceof Error ? error.message : String(error));
  }

  process.exitCode = 1;
});
