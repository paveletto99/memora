import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { apiEnvironment, loadApiServerConfig, resolveCallerFromEnvironment } from "./config.js";

describe("loadApiServerConfig", () => {
  it.effect("serves 127.0.0.1:4000 as graphql-user on the default database when nothing is set", () =>
    Effect.gen(function* () {
      const config = yield* loadApiServerConfig(apiEnvironment({}));

      expect(config).toEqual({
        caller: { projectIds: [], teamId: undefined, userId: "graphql-user" },
        databasePath: undefined,
        host: "127.0.0.1",
        port: 4000,
      });
    }),
  );

  it.effect("prefers the MEMORA_API_ variables over the shared ones", () =>
    Effect.gen(function* () {
      const config = yield* loadApiServerConfig(
        apiEnvironment({
          MEMORA_API_DATABASE_PATH: "/data/api.sqlite",
          MEMORA_API_HOST: "0.0.0.0",
          MEMORA_API_PORT: "4100",
          MEMORA_API_PROJECT_IDS: "project-1, project-2,",
          MEMORA_API_TEAM_ID: "team-api",
          MEMORA_API_USER_ID: " user-api ",
          MEMORA_DATABASE_PATH: "/data/shared.sqlite",
          MEMORA_PROJECT_IDS: "project-shared",
          MEMORA_TEAM_ID: "team-shared",
          MEMORA_USER_ID: "user-shared",
          PORT: "5000",
        }),
      );

      expect(config).toEqual({
        caller: { projectIds: ["project-1", "project-2"], teamId: "team-api", userId: "user-api" },
        databasePath: "/data/api.sqlite",
        host: "0.0.0.0",
        port: 4100,
      });
    }),
  );

  it.effect("falls back to the shared variables and PORT", () =>
    Effect.gen(function* () {
      const config = yield* loadApiServerConfig(
        apiEnvironment({
          MEMORA_DATABASE_PATH: "/data/shared.sqlite",
          MEMORA_PROJECT_IDS: "project-shared",
          MEMORA_TEAM_ID: "team-shared",
          MEMORA_USER_ID: "user-shared",
          PORT: "5000",
        }),
      );

      expect(config).toEqual({
        caller: { projectIds: ["project-shared"], teamId: "team-shared", userId: "user-shared" },
        databasePath: "/data/shared.sqlite",
        host: "127.0.0.1",
        port: 5000,
      });
    }),
  );

  it.effect("counts empty values as unset, falling back to the shared variables and defaults", () =>
    Effect.gen(function* () {
      const config = yield* loadApiServerConfig(
        apiEnvironment({
          MEMORA_API_DATABASE_PATH: "",
          MEMORA_API_HOST: "",
          MEMORA_API_PORT: "",
          MEMORA_API_PROJECT_IDS: "",
          MEMORA_API_TEAM_ID: " ",
          MEMORA_API_USER_ID: "",
          MEMORA_DATABASE_PATH: "/data/shared.sqlite",
          MEMORA_PROJECT_IDS: "project-shared",
          MEMORA_TEAM_ID: "team-shared",
          MEMORA_USER_ID: "user-shared",
          PORT: "5000",
        }),
      );

      expect(config).toEqual({
        caller: { projectIds: ["project-shared"], teamId: "team-shared", userId: "user-shared" },
        databasePath: "/data/shared.sqlite",
        host: "127.0.0.1",
        port: 5000,
      });
    }),
  );

  it.effect("serves on 127.0.0.1:4000 when every host and port variable is empty", () =>
    Effect.gen(function* () {
      const config = yield* loadApiServerConfig(apiEnvironment({ MEMORA_API_HOST: "", MEMORA_API_PORT: "", PORT: "" }));

      expect(config).toMatchObject({ host: "127.0.0.1", port: 4000 });
    }),
  );

  it.effect.each([
    { MEMORA_API_PORT: "abc" },
    { MEMORA_API_PORT: "0" },
    { MEMORA_API_PORT: "-1", PORT: "5000" },
    { PORT: "http" },
  ])("fails on the invalid port in %o", (environment) =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(loadApiServerConfig(apiEnvironment(environment)));
      const value = environment.MEMORA_API_PORT ?? environment.PORT;

      expect(error._tag).toBe("InvalidPortError");
      expect(error.message).toBe(`Invalid port value: ${value}`);
    }),
  );
});

describe("resolveCallerFromEnvironment", () => {
  it("reads the caller from the environment it is given", () => {
    expect(
      resolveCallerFromEnvironment({
        MEMORA_API_TEAM_ID: "team-api",
        MEMORA_PROJECT_IDS: " project-1 ,, project-2 ",
        MEMORA_USER_ID: "user-shared",
      }),
    ).toEqual({ projectIds: ["project-1", "project-2"], teamId: "team-api", userId: "user-shared" });
  });
});
