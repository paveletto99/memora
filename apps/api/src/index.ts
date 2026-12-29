import path from "node:path";
import { fileURLToPath } from "node:url";
import { logFailures, observabilityLayer, runMain, withLogCategory } from "@memora/core/runtime";
import { config } from "dotenv";
import { Effect } from "effect";
import { loadApiServerConfig } from "./config.js";
import { listenMemoraGraphqlServer, makeMemoraGraphqlServer, MEMORA_API_SERVICE_NAME } from "./server.js";

export * from "./server.js";

const rootDir = path.resolve(import.meta.dirname, "../../../");

config({ quiet: true }); // Try current directory first
config({ path: path.join(rootDir, ".env"), quiet: true }); // Also try root directory (fallback for shared values)

// Serves until interrupted; closing the scope stops the HTTP server and closes the database.
const serveApi = Effect.gen(function* () {
  const settings = yield* loadApiServerConfig();
  const server = yield* makeMemoraGraphqlServer({
    databasePath: settings.databasePath,
    getCaller: () => settings.caller,
  });
  const listening = yield* listenMemoraGraphqlServer(server, { host: settings.host, port: settings.port });

  yield* Effect.logInfo(`Memora GraphQL API listening on ${listening.url}`).pipe(withLogCategory("api.http"));

  return yield* Effect.never;
}).pipe(Effect.scoped);

/** The package version: tsdown replaces `process.env.npm_package_version` when it builds dist. */
const API_SERVICE_VERSION = process.env.npm_package_version ?? "0.0.0";

// Telemetry stays off: the API only writes LogTape logs, as it did before it ran on Effect.
const apiObservabilityLayer = observabilityLayer({
  serviceName: MEMORA_API_SERVICE_NAME,
  serviceVersion: API_SERVICE_VERSION,
  telemetryEnabled: false,
});

if (isMainModule(import.meta.url)) {
  runMain(serveApi.pipe(logFailures, withLogCategory("api.entrypoint"), Effect.provide(apiObservabilityLayer)));
}

function isMainModule(moduleUrl: string): boolean {
  const scriptPath = process.argv[1];

  return Boolean(scriptPath) && fileURLToPath(moduleUrl) === scriptPath;
}
