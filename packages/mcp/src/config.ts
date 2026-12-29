import { InternalError, ValidationError } from "@memora/core/domain";
import { Config, ConfigProvider, Effect, Option } from "effect";
import type { CallerIdentity } from "./tools.js";

// How the MCP server reads its settings from the environment. Every variable keeps the name,
// precedence, and default it had when the server read `process.env` directly.

/**
 * The environment as the MCP server reads it. Empty values stay values instead of counting as unset,
 * as with the `process.env` reads this replaces: an empty MEMORA_MCP_PROJECT_IDS allows no project,
 * an empty MEMORA_MCP_DATABASE_PATH opens the default database, and an empty MEMORA_MCP_HOST listens
 * on every interface.
 */
export function environmentConfigProvider(): ConfigProvider.ConfigProvider {
  return ConfigProvider.fromEnv({ preserveEmptyStrings: true });
}

/**
 * The caller of every tool call: `getCaller` (asked on each call), else `caller`, else the identity in
 * MEMORA_MCP_USER_ID, MEMORA_MCP_TEAM_ID, and MEMORA_MCP_PROJECT_IDS (comma-separated, untrimmed),
 * read once. Without a user ID each call fails with InternalError.
 */
export const resolveCaller = Effect.fnUntraced(function* (injected: {
  readonly caller?: CallerIdentity;
  readonly getCaller?: () => CallerIdentity;
}) {
  const { caller, getCaller } = injected;
  if (getCaller) {
    return Effect.sync(getCaller);
  }

  if (caller) {
    return Effect.succeed(caller);
  }

  const userId = yield* Config.option(Config.String("MEMORA_MCP_USER_ID"));
  const teamId = yield* Config.option(Config.String("MEMORA_MCP_TEAM_ID"));
  const projectIds = yield* Config.option(Config.String("MEMORA_MCP_PROJECT_IDS"));

  if (Option.isNone(userId) || userId.value.length === 0) {
    return Effect.fail(new InternalError({ message: "MEMORA_MCP_USER_ID is not set" }));
  }

  return Effect.succeed({
    projectIds: Option.match(projectIds, { onNone: () => [], onSome: (value) => value.split(",") }),
    teamId: Option.getOrUndefined(teamId),
    userId: userId.value,
  });
});

/** The `databasePath` option, else MEMORA_MCP_DATABASE_PATH; with neither the server cannot start. */
export const resolveDatabasePath = Effect.fnUntraced(function* (databasePath: string | undefined) {
  if (databasePath !== undefined) {
    return databasePath;
  }

  const environmentDatabasePath = yield* Config.option(Config.String("MEMORA_MCP_DATABASE_PATH"));

  if (Option.isNone(environmentDatabasePath)) {
    return yield* new ValidationError({ message: "MEMORA_MCP_DATABASE_PATH is not set" });
  }

  return environmentDatabasePath.value;
});

/**
 * The `enableVectorSearch` option, else whether MEMORA_MCP_ENABLE_VECTOR_SEARCH is exactly `true`.
 * Config.Boolean is not used: it would also accept `yes`, `on`, or `1` and reject other values.
 */
export const resolveVectorSearch = Effect.fnUntraced(function* (enableVectorSearch: boolean | undefined) {
  if (enableVectorSearch !== undefined) {
    return enableVectorSearch;
  }

  return Option.contains(yield* Config.option(Config.String("MEMORA_MCP_ENABLE_VECTOR_SEARCH")), "true");
});
