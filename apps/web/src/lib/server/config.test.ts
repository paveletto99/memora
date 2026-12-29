import { WebConfig, webConfigLayer } from "$lib/server/config";
import { describe, expect, it } from "@effect/vitest";
import { Effect, Option } from "effect";

function readConfig(env: Record<string, string | undefined>) {
  return WebConfig.pipe(Effect.provide(webConfigLayer(env)));
}

describe("webConfigLayer", () => {
  it.effect("defaults the project, team, and service name and leaves the endpoint unset", () =>
    Effect.gen(function* () {
      expect(yield* readConfig({})).toEqual({
        graphqlEndpoint: Option.none(),
        projectId: "memora",
        serviceName: "memora-web",
        teamId: "team-context-engine",
      });
    }),
  );

  it.effect("prefers the web-specific variables", () =>
    Effect.gen(function* () {
      const config = yield* readConfig({
        MEMORA_API_GRAPHQL_URL: "http://api.test/graphql",
        MEMORA_API_TEAM_ID: "api-team",
        MEMORA_GRAPHQL_ENDPOINT: "http://shared.test/graphql",
        MEMORA_PROJECT_ID: "shared-project",
        MEMORA_TEAM_ID: "shared-team",
        MEMORA_WEB_GRAPHQL_ENDPOINT: "http://web.test/graphql",
        MEMORA_WEB_PROJECT_ID: "web-project",
        MEMORA_WEB_SERVICE_NAME: "web-service",
        MEMORA_WEB_TEAM_ID: "web-team",
        OTEL_SERVICE_NAME: "otel-service",
      });

      expect(config).toEqual({
        graphqlEndpoint: Option.some("http://web.test/graphql"),
        projectId: "web-project",
        serviceName: "web-service",
        teamId: "web-team",
      });
    }),
  );

  it.effect("falls back through the shared variables in order", () =>
    Effect.gen(function* () {
      const shared = yield* readConfig({
        MEMORA_API_GRAPHQL_URL: "http://api.test/graphql",
        MEMORA_API_TEAM_ID: "api-team",
        MEMORA_GRAPHQL_ENDPOINT: "http://shared.test/graphql",
        MEMORA_PROJECT_ID: "shared-project",
        MEMORA_TEAM_ID: "shared-team",
        OTEL_SERVICE_NAME: "otel-service",
      });
      const last = yield* readConfig({
        MEMORA_API_GRAPHQL_URL: "http://api.test/graphql",
        MEMORA_TEAM_ID: "shared-team",
      });

      expect(shared).toEqual({
        graphqlEndpoint: Option.some("http://shared.test/graphql"),
        projectId: "shared-project",
        serviceName: "otel-service",
        teamId: "api-team",
      });
      expect(last.graphqlEndpoint).toEqual(Option.some("http://api.test/graphql"));
      expect(last.teamId).toBe("shared-team");
    }),
  );

  it.effect("treats empty variables as unset", () =>
    Effect.gen(function* () {
      const config = yield* readConfig({
        MEMORA_GRAPHQL_ENDPOINT: "http://shared.test/graphql",
        MEMORA_TEAM_ID: "shared-team",
        MEMORA_WEB_GRAPHQL_ENDPOINT: "",
        MEMORA_WEB_PROJECT_ID: "",
        MEMORA_WEB_TEAM_ID: "",
      });

      expect(config.graphqlEndpoint).toEqual(Option.some("http://shared.test/graphql"));
      expect(config.projectId).toBe("memora");
      expect(config.teamId).toBe("shared-team");
    }),
  );

  it.effect("trims service names and skips blank ones", () =>
    Effect.gen(function* () {
      const fromOtel = yield* readConfig({ MEMORA_WEB_SERVICE_NAME: "   ", OTEL_SERVICE_NAME: " otel-service " });
      const allBlank = yield* readConfig({ MEMORA_WEB_SERVICE_NAME: " ", OTEL_SERVICE_NAME: "\t" });

      expect(fromOtel.serviceName).toBe("otel-service");
      expect(allBlank.serviceName).toBe("memora-web");
    }),
  );
});
