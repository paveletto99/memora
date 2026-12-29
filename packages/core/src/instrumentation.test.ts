import { describe, expect, it } from "@effect/vitest";
import { metrics } from "@opentelemetry/api";
import {
  AggregationTemporality,
  InMemoryMetricExporter,
  MeterProvider,
  PeriodicExportingMetricReader,
} from "@opentelemetry/sdk-metrics";
import { recordHttpResponseMetric, recordWorkerJobMetric } from "./instrumentation.js";

// Entry points start the SDK after this module has loaded, so each test registers its provider only
// after the import above has run. Shutting the provider down exports what was recorded once.
async function collectMetricNames(record: () => void): Promise<Array<string>> {
  const exporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
  const provider = new MeterProvider({
    readers: [new PeriodicExportingMetricReader({ exporter, exportIntervalMillis: 60_000 })],
  });
  metrics.setGlobalMeterProvider(provider);

  try {
    record();
  } finally {
    metrics.disable();
    await provider.shutdown();
  }

  return exporter
    .getMetrics()
    .flatMap((resourceMetrics) => resourceMetrics.scopeMetrics)
    .flatMap((scopeMetrics) => scopeMetrics.metrics)
    .map((metric) => metric.descriptor.name);
}

describe("metric instruments", () => {
  it("record through a MeterProvider registered after the module loaded", async () => {
    const names = await collectMetricNames(() =>
      recordHttpResponseMetric({ method: "POST", route: "/mcp", routeGroup: "mcp", statusCode: 200 }),
    );

    expect(names).toEqual(["app.server.response"]);
  });

  it("move to a MeterProvider registered after an earlier one was used", async () => {
    await collectMetricNames(() =>
      recordWorkerJobMetric({ durationMs: 5, jobType: "extraction", status: "succeeded" }),
    );

    const names = await collectMetricNames(() =>
      recordWorkerJobMetric({ durationMs: 7, jobType: "indexing", status: "failed" }),
    );

    expect(names).toEqual(["worker.job.runs", "worker.job.duration"]);
  });
});
