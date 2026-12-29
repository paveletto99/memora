import { getNodeAutoInstrumentations } from "@opentelemetry/auto-instrumentations-node";
import { OTLPMetricExporter } from "@opentelemetry/exporter-metrics-otlp-grpc";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-grpc";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { PeriodicExportingMetricReader } from "@opentelemetry/sdk-metrics";
import { NodeSDK } from "@opentelemetry/sdk-node";
import { ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION } from "@opentelemetry/semantic-conventions";

export interface TelemetryOptions {
  serviceName: string;
  serviceVersion: string;
}

/**
 * Builds the OpenTelemetry NodeSDK without starting it. Exporter endpoints come from the standard
 * OTEL_EXPORTER_OTLP_* variables and OTEL_SDK_DISABLED=true turns `start()` into a no-op.
 */
export function createTelemetrySdk(options: TelemetryOptions): NodeSDK {
  return new NodeSDK({
    resource: resourceFromAttributes({
      [ATTR_SERVICE_NAME]: options.serviceName,
      [ATTR_SERVICE_VERSION]: options.serviceVersion,
    }),

    traceExporter: new OTLPTraceExporter({
      url: process.env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT ?? process.env.OTEL_EXPORTER_OTLP_ENDPOINT,
    }),

    metricReader: new PeriodicExportingMetricReader({
      exporter: new OTLPMetricExporter({
        url: process.env.OTEL_EXPORTER_OTLP_METRICS_ENDPOINT ?? process.env.OTEL_EXPORTER_OTLP_ENDPOINT,
      }),
      exportIntervalMillis: Number(process.env.OTEL_METRIC_EXPORT_INTERVAL_MS ?? 5000),
    }),

    instrumentations: [getNodeAutoInstrumentations()],
  });
}

/**
 * Starts telemetry for code that does not run under `runMain`: installs SIGTERM/SIGINT handlers that
 * flush the SDK and re-raise the signal. Effect entry points use `observabilityLayer` instead, which
 * shuts the SDK down as a finalizer.
 */
export function startTelemetry(options: TelemetryOptions): NodeSDK {
  const sdk = createTelemetrySdk(options);

  sdk.start();

  async function shutdown(signal: string) {
    try {
      await sdk.shutdown();
    } finally {
      process.kill(process.pid, signal);
    }
  }

  process.once("SIGTERM", () => void shutdown("SIGTERM"));
  process.once("SIGINT", () => void shutdown("SIGINT"));

  return sdk;
}
