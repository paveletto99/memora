import { describe, expect, it } from "@effect/vitest";
import { ConfigProvider, Effect } from "effect";
import type { Layer } from "effect";
import {
  cliObservabilitySettings,
  environmentCliOptions,
  environmentConfigProvider,
  resolveCaller,
  resolveDatabasePath,
  resolveObservationSettings,
  resolveVectorSearch,
} from "./config.js";

function environment(env: Record<string, string>): Layer.Layer<never> {
  return ConfigProvider.layer(environmentConfigProvider(env));
}

function serviceName(env: Record<string, string>) {
  return cliObservabilitySettings.pipe(
    Effect.map((settings) => settings.serviceName),
    Effect.provide(environment(env)),
  );
}

describe("resolveDatabasePath", () => {
  it.effect("prefers the databasePath option over MEMORA_MCP_DATABASE_PATH", () =>
    Effect.gen(function* () {
      const databasePath = yield* resolveDatabasePath("option.sqlite").pipe(
        Effect.provide(environment({ MEMORA_MCP_DATABASE_PATH: "environment.sqlite" })),
      );

      expect(databasePath).toBe("option.sqlite");
    }),
  );

  it.effect("falls back to MEMORA_MCP_DATABASE_PATH", () =>
    Effect.gen(function* () {
      const fromEnvironment = yield* resolveDatabasePath(undefined).pipe(
        Effect.provide(environment({ MEMORA_MCP_DATABASE_PATH: "environment.sqlite" })),
      );

      expect(fromEnvironment).toBe("environment.sqlite");
    }),
  );

  it.effect("fails when neither is set, counting an empty MEMORA_MCP_DATABASE_PATH as unset", () =>
    Effect.gen(function* () {
      const environments: Array<Record<string, string>> = [{}, { MEMORA_MCP_DATABASE_PATH: "" }];

      for (const env of environments) {
        const error = yield* resolveDatabasePath(undefined).pipe(Effect.provide(environment(env)), Effect.flip);

        expect(error).toMatchObject({ _tag: "ValidationError", message: "MEMORA_MCP_DATABASE_PATH is not set" });
      }
    }),
  );
});

describe("resolveVectorSearch", () => {
  it.effect("prefers the enableVectorSearch option over MEMORA_MCP_ENABLE_VECTOR_SEARCH", () =>
    Effect.gen(function* () {
      const disabled = yield* resolveVectorSearch(false).pipe(
        Effect.provide(environment({ MEMORA_MCP_ENABLE_VECTOR_SEARCH: "true" })),
      );
      const enabled = yield* resolveVectorSearch(true).pipe(Effect.provide(environment({})));

      expect(disabled).toBe(false);
      expect(enabled).toBe(true);
    }),
  );

  it.effect("enables vector search only when MEMORA_MCP_ENABLE_VECTOR_SEARCH is exactly true", () =>
    Effect.gen(function* () {
      const values = ["true", "TRUE", "1", "yes", "on", " true", ""];
      const results: Record<string, boolean> = {};

      for (const value of values) {
        results[value] = yield* resolveVectorSearch(undefined).pipe(
          Effect.provide(environment({ MEMORA_MCP_ENABLE_VECTOR_SEARCH: value })),
        );
      }

      expect(results).toEqual({
        "": false,
        " true": false,
        "1": false,
        on: false,
        true: true,
        TRUE: false,
        yes: false,
      });
      expect(yield* resolveVectorSearch(undefined).pipe(Effect.provide(environment({})))).toBe(false);
    }),
  );
});

describe("resolveCaller", () => {
  const environmentCaller = environment({
    MEMORA_MCP_PROJECT_IDS: "project-1",
    MEMORA_MCP_TEAM_ID: "team-env",
    MEMORA_MCP_USER_ID: "user-env",
  });

  it.effect("asks getCaller on every call, ahead of caller and the environment", () =>
    Effect.gen(function* () {
      let calls = 0;
      const caller = yield* resolveCaller({
        caller: { projectIds: [], userId: "user-option" },
        getCaller: () => {
          calls += 1;
          return { projectIds: [], userId: `user-${calls}` };
        },
      }).pipe(Effect.provide(environmentCaller));

      expect(calls).toBe(0);
      expect(yield* caller).toEqual({ projectIds: [], userId: "user-1" });
      expect(yield* caller).toEqual({ projectIds: [], userId: "user-2" });
    }),
  );

  it.effect("prefers caller over the environment", () =>
    Effect.gen(function* () {
      const caller = yield* resolveCaller({ caller: { projectIds: [], userId: "user-option" } }).pipe(
        Effect.provide(environmentCaller),
      );

      expect(yield* caller).toEqual({ projectIds: [], userId: "user-option" });
    }),
  );

  it.effect("reads the environment's identity, splitting project IDs on commas without trimming", () =>
    Effect.gen(function* () {
      const caller = yield* resolveCaller({}).pipe(
        Effect.provide(
          environment({
            MEMORA_MCP_PROJECT_IDS: "project-1, project-2,",
            MEMORA_MCP_TEAM_ID: "team-1",
            MEMORA_MCP_USER_ID: "user-1",
          }),
        ),
      );
      const withoutScope = yield* resolveCaller({}).pipe(Effect.provide(environment({ MEMORA_MCP_USER_ID: "user-1" })));
      const emptyProjects = yield* resolveCaller({}).pipe(
        Effect.provide(environment({ MEMORA_MCP_PROJECT_IDS: "", MEMORA_MCP_USER_ID: "user-1" })),
      );

      expect(yield* caller).toEqual({
        projectIds: ["project-1", " project-2", ""],
        teamId: "team-1",
        userId: "user-1",
      });
      expect(yield* withoutScope).toEqual({ projectIds: [], teamId: undefined, userId: "user-1" });
      // An empty MEMORA_MCP_PROJECT_IDS counts as unset, so the caller is not limited to any project.
      expect(yield* emptyProjects).toEqual({ projectIds: [], teamId: undefined, userId: "user-1" });
    }),
  );

  it.effect("fails every call with InternalError when MEMORA_MCP_USER_ID is unset or empty", () =>
    Effect.gen(function* () {
      const environments: Array<Record<string, string>> = [{}, { MEMORA_MCP_USER_ID: "" }];

      for (const env of environments) {
        const caller = yield* resolveCaller({}).pipe(Effect.provide(environment(env)));
        const error = yield* Effect.flip(caller);

        expect(error).toMatchObject({ _tag: "InternalError", message: "MEMORA_MCP_USER_ID is not set" });
      }
    }),
  );
});

describe("environmentCliOptions", () => {
  it.effect("defaults to stdio on 127.0.0.1:5173", () =>
    Effect.gen(function* () {
      const options = yield* environmentCliOptions.pipe(Effect.provide(environment({})));

      expect(options).toEqual({ host: "127.0.0.1", mode: "stdio", port: 5173 });
    }),
  );

  it.effect("reads MEMORA_MCP_TRANSPORT, MEMORA_MCP_HOST, and MEMORA_MCP_PORT", () =>
    Effect.gen(function* () {
      const options = yield* environmentCliOptions.pipe(
        Effect.provide(
          environment({ MEMORA_MCP_HOST: "0.0.0.0", MEMORA_MCP_PORT: "8080", MEMORA_MCP_TRANSPORT: "http" }),
        ),
      );

      expect(options).toEqual({ host: "0.0.0.0", mode: "http", port: 8080 });
    }),
  );

  it.effect("treats any transport other than http as stdio", () =>
    Effect.gen(function* () {
      for (const transport of ["HTTP", "sse", "stdio", ""]) {
        const options = yield* environmentCliOptions.pipe(
          Effect.provide(environment({ MEMORA_MCP_TRANSPORT: transport })),
        );

        expect(options.mode).toBe("stdio");
      }
    }),
  );

  it.effect("parses the port leniently, as parseInt does, and serves on 127.0.0.1 for an empty host", () =>
    Effect.gen(function* () {
      const ports: Record<string, number> = {};

      for (const port of ["", "8080abc", "abc"]) {
        const options = yield* environmentCliOptions.pipe(Effect.provide(environment({ MEMORA_MCP_PORT: port })));
        ports[port] = options.port;
      }

      const emptyHost = yield* environmentCliOptions.pipe(Effect.provide(environment({ MEMORA_MCP_HOST: "" })));

      expect(ports).toEqual({ "": 5173, "8080abc": 8080, abc: Number.NaN });
      expect(emptyHost.host).toBe("127.0.0.1");
    }),
  );
});

describe("cliObservabilitySettings", () => {
  it.effect("defaults to the apps-mcp service with telemetry on", () =>
    Effect.gen(function* () {
      const settings = yield* cliObservabilitySettings.pipe(Effect.provide(environment({})));

      expect(settings).toEqual({ serviceName: "apps-mcp", telemetryEnabled: true });
    }),
  );

  it.effect("names the service after OTEL_SERVICE_NAME, then MEMORA_MCP_SERVICE_NAME, skipping blank values", () =>
    Effect.gen(function* () {
      expect(yield* serviceName({ MEMORA_MCP_SERVICE_NAME: "memora-mcp", OTEL_SERVICE_NAME: " otel-mcp " })).toBe(
        "otel-mcp",
      );
      expect(yield* serviceName({ MEMORA_MCP_SERVICE_NAME: " memora-mcp ", OTEL_SERVICE_NAME: "  " })).toBe(
        "memora-mcp",
      );
      expect(yield* serviceName({ MEMORA_MCP_SERVICE_NAME: "", OTEL_SERVICE_NAME: " " })).toBe("apps-mcp");
    }),
  );

  it.effect("turns telemetry off only when MEMORA_MCP_TELEMETRY_ENABLED is exactly false", () =>
    Effect.gen(function* () {
      const telemetry: Record<string, boolean> = {};

      for (const value of ["false", "FALSE", "0", "no", ""]) {
        const settings = yield* cliObservabilitySettings.pipe(
          Effect.provide(environment({ MEMORA_MCP_TELEMETRY_ENABLED: value })),
        );
        telemetry[value] = settings.telemetryEnabled;
      }

      expect(telemetry).toEqual({ "": true, "0": true, false: false, FALSE: true, no: true });
    }),
  );
});

function observationSettings(transport: "http" | "sse" | "stdio" | undefined, env: Record<string, string>) {
  return resolveObservationSettings(transport).pipe(Effect.provide(environment(env)));
}

describe("resolveObservationSettings", () => {
  it.effect("reports the transport option over MEMORA_MCP_TRANSPORT, then MCP_TRANSPORT", () =>
    Effect.gen(function* () {
      const env = { MCP_TRANSPORT: "sse", MEMORA_MCP_TRANSPORT: "http" };

      expect((yield* observationSettings("stdio", env)).transport).toBe("stdio");
      expect((yield* observationSettings(undefined, env)).transport).toBe("http");
      expect(
        (yield* observationSettings(undefined, { MCP_TRANSPORT: "sse", MEMORA_MCP_TRANSPORT: "" })).transport,
      ).toBe("sse");
    }),
  );

  it.effect("counts tcp as http and any other transport as stdio", () =>
    Effect.gen(function* () {
      const transports: Record<string, string> = {};

      for (const value of ["tcp", "websocket", "HTTP"]) {
        transports[value] = (yield* observationSettings(undefined, { MEMORA_MCP_TRANSPORT: value })).transport;
      }

      expect(transports).toEqual({ HTTP: "stdio", tcp: "http", websocket: "stdio" });
      expect((yield* observationSettings(undefined, {})).transport).toBe("stdio");
    }),
  );

  it.effect("reads the protocol version from MCP_PROTOCOL_VERSION, then MEMORA_MCP_PROTOCOL_VERSION", () =>
    Effect.gen(function* () {
      const versions: Array<Record<string, string>> = [
        { MCP_PROTOCOL_VERSION: " 2025-11-25 ", MEMORA_MCP_PROTOCOL_VERSION: "2025-03-26" },
        { MCP_PROTOCOL_VERSION: " ", MEMORA_MCP_PROTOCOL_VERSION: " 2025-03-26 " },
        {},
      ];
      const protocolVersions: Array<string> = [];

      for (const env of versions) {
        protocolVersions.push((yield* observationSettings(undefined, env)).protocolVersion);
      }

      expect(protocolVersions).toEqual(["2025-11-25", "2025-03-26", "2025-06-18"]);
    }),
  );
});
