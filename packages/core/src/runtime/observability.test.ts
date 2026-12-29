import { afterEach, beforeEach, describe, expect, it } from "@effect/vitest";
import { configure, reset } from "@logtape/logtape";
import type { LogRecord } from "@logtape/logtape";
import { Effect } from "effect";
import { logTapeLoggerLayer } from "./logging.js";
import { shutdownTelemetrySdk } from "./observability.js";

describe("shutdownTelemetrySdk", () => {
  const records: Array<LogRecord> = [];

  beforeEach(async () => {
    records.length = 0;
    await configure({
      loggers: [
        { category: ["memora"], lowestLevel: "trace", sinks: ["capture"] },
        { category: ["logtape", "meta"], lowestLevel: "error", sinks: [] },
      ],
      reset: true,
      sinks: { capture: (record) => records.push(record) },
    });
  });

  afterEach(async () => {
    await reset();
  });

  it.effect("logs a failed shutdown as a warning that carries the SDK's error", () =>
    Effect.gen(function* () {
      const exportFailure = new Error("PeriodicExportingMetricReader: metrics export failed (14 UNAVAILABLE)");

      yield* shutdownTelemetrySdk({ shutdown: () => Promise.reject(exportFailure) });

      expect(records.map((record) => [record.level, record.message])).toEqual([
        ["warning", ["OpenTelemetry SDK shutdown failed"]],
      ]);
      expect(records[0]?.properties.cause).toContain(
        "Error: PeriodicExportingMetricReader: metrics export failed (14 UNAVAILABLE)",
      );
    }).pipe(Effect.provide(logTapeLoggerLayer)),
  );

  it.effect("logs nothing when the SDK shuts down", () =>
    Effect.gen(function* () {
      yield* shutdownTelemetrySdk({ shutdown: () => Promise.resolve() });

      expect(records).toEqual([]);
    }).pipe(Effect.provide(logTapeLoggerLayer)),
  );
});
