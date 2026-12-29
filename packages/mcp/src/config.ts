import { InternalError, ValidationError } from "@memora/core/domain";
import { Config, ConfigProvider, Effect, Option } from "effect";
import type { CallerIdentity } from "./tools.js";

// How the MCP server and its CLI read their settings from the environment. Every variable keeps the
// name, precedence, and default it had when they read `process.env` directly.

/** The package version: tsdown replaces `process.env.npm_package_version` when it builds dist. */
export const MCP_SERVER_VERSION = process.env.npm_package_version ?? "0.0.0";

const DEFAULT_HOST = "127.0.0.1";
const DEFAULT_PORT = 5173;
const DEFAULT_SERVICE_NAME = "apps-mcp";

export type TransportMode = "http" | "stdio";

export type CliOptions = {
  readonly host: string;
  readonly mode: TransportMode;
  readonly port: number;
};

/**
 * The environment as the MCP server reads it (`env` replaces `process.env` in tests). Empty values
 * stay values instead of counting as unset, as with the `process.env` reads this replaces: an empty
 * MEMORA_MCP_PROJECT_IDS allows no project, an empty MEMORA_MCP_DATABASE_PATH opens the default
 * database, and an empty MEMORA_MCP_HOST listens on every interface.
 */
export function environmentConfigProvider(env?: Record<string, string>): ConfigProvider.ConfigProvider {
  return ConfigProvider.fromEnv({ env, preserveEmptyStrings: true });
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

/**
 * The CLI's options before its flags apply: MEMORA_MCP_TRANSPORT (`http`, anything else is stdio),
 * MEMORA_MCP_HOST (default 127.0.0.1), and MEMORA_MCP_PORT (default 5173 when unset or empty;
 * otherwise parsed with parseInt, so a malformed port fails when the server listens).
 */
export const environmentCliOptions = Effect.gen(function* () {
  const transport = yield* Config.option(Config.String("MEMORA_MCP_TRANSPORT"));
  const host = yield* Config.String("MEMORA_MCP_HOST").pipe(Config.withDefault(DEFAULT_HOST));
  const port = yield* Config.option(Config.String("MEMORA_MCP_PORT"));

  return {
    host,
    mode: Option.contains(transport, "http") ? "http" : "stdio",
    port: Option.match(port, {
      onNone: () => DEFAULT_PORT,
      onSome: (value) => (value.length === 0 ? DEFAULT_PORT : Number.parseInt(value, 10)),
    }),
  } satisfies CliOptions;
});

/**
 * The CLI's observability settings. The service name is OTEL_SERVICE_NAME, else
 * MEMORA_MCP_SERVICE_NAME, else `apps-mcp`, skipping blank values and trimming the one used.
 * Telemetry is on unless MEMORA_MCP_TELEMETRY_ENABLED is exactly `false`.
 */
export const cliObservabilitySettings = Effect.gen(function* () {
  const serviceName = [
    yield* Config.option(Config.String("OTEL_SERVICE_NAME")),
    yield* Config.option(Config.String("MEMORA_MCP_SERVICE_NAME")),
  ]
    .map((value) => Option.getOrElse(value, () => "").trim())
    .find((value) => value.length > 0);
  const telemetryEnabled = yield* Config.option(Config.String("MEMORA_MCP_TELEMETRY_ENABLED"));

  return {
    serviceName: serviceName ?? DEFAULT_SERVICE_NAME,
    telemetryEnabled: !Option.contains(telemetryEnabled, "false"),
  };
});
