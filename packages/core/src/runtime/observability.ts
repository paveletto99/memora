import { layerGlobal as otelTracerLayer } from "@effect/opentelemetry/OtelTracer";
import { Cause, Effect, Layer } from "effect";
import { disposeLogger, initializeLogger } from "../../logger/logging.js";
import { logTapeLoggerLayer } from "./logging.js";

export type ObservabilityOptions = {
  /** Service name for LogTape's OpenTelemetry sink and the NodeSDK resource. */
  readonly serviceName: string;
  readonly serviceVersion: string;
  /** Starts the OpenTelemetry NodeSDK and exports Effect spans through it. */
  readonly telemetryEnabled: boolean;
};

/**
 * Observability for an entry point: LogTape configured for the service, Effect logs routed through
 * LogTape, and, when telemetry is enabled, the NodeSDK started with Effect spans backed by
 * OpenTelemetry spans. Telemetry is acquired after logging and released before it, so shutdown
 * problems can still be logged; releasing the layer flushes both. Provide it outermost in the
 * program passed to `runMain`.
 */
export function observabilityLayer(options: ObservabilityOptions) {
  const logging = Layer.mergeAll(
    Layer.effectDiscard(
      Effect.acquireRelease(
        Effect.promise(() => initializeLogger({ serviceName: options.serviceName })),
        () => Effect.promise(() => disposeLogger().catch(reportFlushFailure)),
      ),
    ),
    logTapeLoggerLayer,
  );

  if (!options.telemetryEnabled) {
    return logging;
  }

  const telemetry = Layer.mergeAll(
    Layer.effectDiscard(
      Effect.acquireRelease(
        // Imported on demand: the NodeSDK and its auto-instrumentations add about 130 ms to startup,
        // which every CLI run would otherwise pay with telemetry off.
        Effect.promise(async () => {
          // oxlint-disable-next-line no-restricted-imports -- the one place allowed to load the SDK
          const { createTelemetrySdk } = await import("../telemetry.js");
          const sdk = createTelemetrySdk({ serviceName: options.serviceName, serviceVersion: options.serviceVersion });
          sdk.start();
          return sdk;
        }),
        shutdownTelemetrySdk,
      ),
    ),
    otelTracerLayer,
  );

  return telemetry.pipe(Layer.provideMerge(logging));
}

/**
 * Flushes and stops the SDK. A failure, such as an unreachable collector, only loses telemetry, so it
 * is logged as a warning that carries what the SDK rejected with as its cause.
 */
export function shutdownTelemetrySdk(sdk: { shutdown(): Promise<void> }): Effect.Effect<void> {
  return Effect.tryPromise({ catch: (error) => error, try: () => sdk.shutdown() }).pipe(
    Effect.catch((error) => Effect.logWarning("OpenTelemetry SDK shutdown failed", Cause.fail(error))),
  );
}

// LogTape is gone by the time its own flush fails, so stderr is the only place left to report it.
function reportFlushFailure(error: unknown): void {
  // oxlint-disable-next-line no-console -- see the comment above
  console.error("Failed to flush LogTape sinks", error);
}
