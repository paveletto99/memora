import { Config, ConfigProvider, Context, Effect, Layer, Schema } from "effect";
import type { Option } from "effect";

export type WebConfigShape = {
  /** GraphQL API endpoint, absent when none of the endpoint variables is set. */
  readonly graphqlEndpoint: Option.Option<string>;
  readonly projectId: string;
  /** Service name for the LogTape OpenTelemetry sink. */
  readonly serviceName: string;
  readonly teamId: string;
};

export class WebConfig extends Context.Service<WebConfig, WebConfigShape>()("@memora/web/WebConfig") {}

// ConfigProvider.fromEnvRecord treats empty values as unset, so an empty variable falls through to
// the next name in each list.
const graphqlEndpoint = Config.option(
  Config.String("MEMORA_WEB_GRAPHQL_ENDPOINT").pipe(
    Config.orElse(() => Config.String("MEMORA_GRAPHQL_ENDPOINT")),
    Config.orElse(() => Config.String("MEMORA_API_GRAPHQL_URL")),
  ),
);

const projectId = Config.String("MEMORA_WEB_PROJECT_ID").pipe(
  Config.orElse(() => Config.String("MEMORA_PROJECT_ID")),
  Config.withDefault("memora"),
);

const teamId = Config.String("MEMORA_WEB_TEAM_ID").pipe(
  Config.orElse(() => Config.String("MEMORA_API_TEAM_ID")),
  Config.orElse(() => Config.String("MEMORA_TEAM_ID")),
  Config.withDefault("team-context-engine"),
);

// Service names are trimmed, and a blank value counts as unset.
const nonBlankString = (name: string) => Config.schema(Schema.Trim.check(Schema.isNonEmpty()), name);

const serviceName = nonBlankString("MEMORA_WEB_SERVICE_NAME").pipe(
  Config.orElse(() => nonBlankString("OTEL_SERVICE_NAME")),
  Config.orElse(() => Config.succeed("memora-web")),
);

const webConfig = Config.all({ graphqlEndpoint, projectId, serviceName, teamId });

/** Reads `WebConfig` from an environment record such as SvelteKit's `$env/dynamic/private`. */
export function webConfigLayer(env: Record<string, string | undefined>): Layer.Layer<WebConfig, Config.ConfigError> {
  return Layer.effect(WebConfig, webConfig.parse(ConfigProvider.fromEnvRecord(env)).pipe(Effect.map(WebConfig.of)));
}
