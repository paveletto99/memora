import { logFailures, observabilityLayer, withLogCategory } from "@memora/core/runtime";
import { ConfigProvider, Effect, Layer } from "effect";
import {
  cliObservabilitySettings,
  environmentCliOptions,
  environmentConfigProvider,
  MCP_SERVER_VERSION,
} from "./config.js";
import type { CliOptions, TransportMode } from "./config.js";
import { visibleError } from "./failures.js";

/**
 * Applies the command-line flags over `defaults`, the options from the environment: `http`, `--http`,
 * `stdio`, `--transport <mode>`, `--port <port>`, and `--host <host>`, the last three also as
 * `--flag=value`. A later flag wins; a flag with a missing or invalid value is ignored, as are
 * unknown arguments.
 */
export function parseCliOptions(argv: ReadonlyArray<string>, defaults: CliOptions): CliOptions {
  let { host, mode, port } = defaults;

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];

    if (argument === "http" || argument === "--http") {
      mode = "http";
      continue;
    }

    if (argument === "stdio") {
      mode = "stdio";
      continue;
    }

    if (argument === "--transport" && argv[index + 1]) {
      const value = argv[index + 1];
      if (isTransportMode(value)) {
        mode = value;
        index += 1;
      }
      continue;
    }

    if (argument.startsWith("--transport=")) {
      const value = argument.slice("--transport=".length);
      if (isTransportMode(value)) {
        mode = value;
      }
      continue;
    }

    if (argument === "--port" && argv[index + 1]) {
      const value = Number.parseInt(argv[index + 1], 10);
      if (!Number.isNaN(value)) {
        port = value;
        index += 1;
      }
      continue;
    }

    if (argument.startsWith("--port=")) {
      const value = Number.parseInt(argument.slice("--port=".length), 10);
      if (!Number.isNaN(value)) {
        port = value;
      }
      continue;
    }

    if (argument === "--host" && argv[index + 1]) {
      host = argv[index + 1];
      index += 1;
      continue;
    }

    if (argument.startsWith("--host=")) {
      host = argument.slice("--host=".length);
    }
  }

  return { host, mode, port };
}

/**
 * The program cli.ts runs: the MCP server over stdio (the default) or HTTP until stdin ends or a
 * signal arrives. Logs go to `memora.mcp.entrypoint`. A failure to start logs the error behind it, a
 * repository's own error rather than its PersistenceError, and exits 1.
 */
export function mcpCliProgram(argv: ReadonlyArray<string>) {
  return serve(argv).pipe(
    Effect.scoped,
    Effect.mapError(visibleError),
    logFailures,
    withLogCategory("mcp.entrypoint"),
    Effect.provide(cliObservabilityLayer),
    Effect.provide(ConfigProvider.layer(environmentConfigProvider())),
  );
}

// Untraced: a span around the server's lifetime would only add trace IDs to the startup log line.
const serve = Effect.fnUntraced(function* (argv: ReadonlyArray<string>) {
  const options = parseCliOptions(argv, yield* environmentCliOptions);
  // Imported once telemetry has started, as before, so its instrumentations see these modules load.
  const [{ makeMcpServer }, { serveHttp, serveStdio }] = yield* Effect.promise(() =>
    Promise.all([import("./server.js"), import("./transports.js")]),
  );
  const { server } = yield* makeMcpServer({ transport: options.mode });

  if (options.mode === "http") {
    return yield* serveHttp(server, options);
  }

  return yield* serveStdio(server);
});

const cliObservabilityLayer = Layer.unwrap(
  Effect.map(cliObservabilitySettings, ({ serviceName, telemetryEnabled }) =>
    observabilityLayer({ serviceName, serviceVersion: MCP_SERVER_VERSION, telemetryEnabled }),
  ),
);

function isTransportMode(value: string): value is TransportMode {
  return value === "http" || value === "stdio";
}
