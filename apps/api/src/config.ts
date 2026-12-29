import type { GraphqlCallerIdentity } from "@memora/schemas/graphql";
import { Config, ConfigProvider, Effect, Option, Schema } from "effect";

const DEFAULT_HOST = "127.0.0.1";
const DEFAULT_PORT = 4000;
const DEFAULT_USER_ID = "graphql-user";

/** The settings the API entry point serves with. */
export type ApiServerConfig = {
  readonly caller: GraphqlCallerIdentity;
  /** Undefined selects the db layer's default database, `.memora/memora.sqlite` in the working directory. */
  readonly databasePath: string | undefined;
  readonly host: string;
  readonly port: number;
};

/** MEMORA_API_PORT (or PORT) is set to something other than a positive integer. */
export class InvalidPortError extends Schema.TaggedError<InvalidPortError>()("InvalidPortError", {
  value: Schema.String,
}) {
  override get message(): string {
    return `Invalid port value: ${this.value}`;
  }
}

/**
 * The environment as the API reads it: `environment` when given, otherwise the process environment.
 * A variable set to the empty string counts as unset, as it does for the worker and the web app: an
 * empty MEMORA_API_HOST serves on 127.0.0.1 rather than every interface, and an empty
 * MEMORA_API_PROJECT_IDS falls back to MEMORA_PROJECT_IDS rather than lifting the project scope.
 */
export function apiEnvironment(environment?: Record<string, string | undefined>): ConfigProvider.ConfigProvider {
  return environment === undefined ? ConfigProvider.fromEnv() : ConfigProvider.fromEnvRecord(environment);
}

/**
 * The caller requests run as when no getCaller is injected. MEMORA_API_* variables win over their
 * MEMORA_* counterparts; a blank user or team ID counts as unset.
 */
const callerIdentityConfig: Config.Config<GraphqlCallerIdentity> = Config.all({
  apiProjectIds: optionalVariable("MEMORA_API_PROJECT_IDS"),
  apiTeamId: optionalVariable("MEMORA_API_TEAM_ID"),
  apiUserId: optionalVariable("MEMORA_API_USER_ID"),
  projectIds: optionalVariable("MEMORA_PROJECT_IDS"),
  teamId: optionalVariable("MEMORA_TEAM_ID"),
  userId: optionalVariable("MEMORA_USER_ID"),
}).pipe(
  Config.map((variables) => ({
    projectIds: parseCommaSeparatedList(variables.apiProjectIds ?? variables.projectIds),
    teamId: normalizeOptionalString(variables.apiTeamId) ?? normalizeOptionalString(variables.teamId),
    userId:
      normalizeOptionalString(variables.apiUserId) ?? normalizeOptionalString(variables.userId) ?? DEFAULT_USER_ID,
  })),
);

const serverVariablesConfig = Config.all({
  apiDatabasePath: optionalVariable("MEMORA_API_DATABASE_PATH"),
  apiHost: optionalVariable("MEMORA_API_HOST"),
  apiPort: optionalVariable("MEMORA_API_PORT"),
  caller: callerIdentityConfig,
  databasePath: optionalVariable("MEMORA_DATABASE_PATH"),
  port: optionalVariable("PORT"),
});

/**
 * Reads the server settings from `environment`. MEMORA_API_DATABASE_PATH wins over
 * MEMORA_DATABASE_PATH and MEMORA_API_PORT over PORT; the host defaults to 127.0.0.1 and the port to
 * 4000.
 */
export const loadApiServerConfig: (
  environment?: ConfigProvider.ConfigProvider,
) => Effect.Effect<ApiServerConfig, Config.ConfigError | InvalidPortError> = Effect.fn("ApiServerConfig.load")(
  function* (environment: ConfigProvider.ConfigProvider = apiEnvironment()) {
    const variables = yield* serverVariablesConfig.parse(environment);

    return {
      caller: variables.caller,
      databasePath: variables.apiDatabasePath ?? variables.databasePath,
      host: variables.apiHost ?? DEFAULT_HOST,
      port: yield* parsePort(variables.apiPort ?? variables.port),
    };
  },
);

/** The caller identity configured in `environment`, the process environment by default. */
export function resolveCallerFromEnvironment(environment: NodeJS.ProcessEnv = process.env): GraphqlCallerIdentity {
  // Cannot fail: every variable is optional and any string is accepted.
  return Effect.runSync(callerIdentityConfig.parse(apiEnvironment(environment)));
}

function optionalVariable(name: string): Config.Config<string | undefined> {
  return Config.String(name).pipe(Config.option, Config.map(Option.getOrUndefined));
}

function parsePort(value: string | undefined): Effect.Effect<number, InvalidPortError> {
  if (!value) {
    return Effect.succeed(DEFAULT_PORT);
  }

  const port = Number.parseInt(value, 10);
  return Number.isInteger(port) && port > 0 ? Effect.succeed(port) : Effect.fail(new InvalidPortError({ value }));
}

function normalizeOptionalString(value: string | undefined): string | undefined {
  if (!value) {
    return undefined;
  }

  const normalizedValue = value.trim();
  return normalizedValue.length > 0 ? normalizedValue : undefined;
}

function parseCommaSeparatedList(value: string | undefined): Array<string> {
  if (!value) {
    return [];
  }

  return value
    .split(",")
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0);
}
