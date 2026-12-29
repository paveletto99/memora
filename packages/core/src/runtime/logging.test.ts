import { afterEach, beforeEach, describe, expect, it } from "@effect/vitest";
import { configure, reset } from "@logtape/logtape";
import type { LogRecord } from "@logtape/logtape";
import { Cause, Effect } from "effect";
import { logTapeLoggerLayer, withLogCategory } from "./logging.js";

describe("LogTape logger bridge", () => {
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

  it.effect("writes Effect logs to the annotated LogTape category with annotations as properties", () =>
    Effect.gen(function* () {
      yield* Effect.logInfo("Worker job finished").pipe(
        Effect.annotateLogs("jobId", "job-1"),
        withLogCategory("worker.entrypoint"),
      );

      expect(records).toHaveLength(1);
      expect(records[0]?.category).toEqual(["memora", "worker", "entrypoint"]);
      expect(records[0]?.level).toBe("info");
      expect(records[0]?.message).toEqual(["Worker job finished"]);
      expect(records[0]?.properties).toEqual({ jobId: "job-1" });
    }).pipe(Effect.provide(logTapeLoggerLayer)),
  );

  it.effect("leaves level filtering to LogTape and maps Effect levels", () =>
    Effect.gen(function* () {
      yield* Effect.logDebug("debug detail");
      yield* Effect.logWarning("careful");

      expect(records.map((record) => [record.category, record.level])).toEqual([
        [["memora"], "debug"],
        [["memora"], "warning"],
      ]);
    }).pipe(Effect.provide(logTapeLoggerLayer)),
  );

  it.effect("keeps braces in messages literal instead of reading them as LogTape placeholders", () =>
    Effect.gen(function* () {
      yield* Effect.logInfo("started", { mode: "ok" });

      expect(records[0]?.message).toEqual(['started {"mode":"ok"}']);
    }).pipe(Effect.provide(logTapeLoggerLayer)),
  );

  it.effect("attaches the failure cause and the current span", () =>
    Effect.gen(function* () {
      yield* Effect.logError("Job failed", new Error("disk full")).pipe(Effect.withSpan("Worker.runJob"));
      yield* Effect.logError("Program failed", Cause.fail(new Error("disk full")));

      const [inSpan, withCause] = records;
      expect(inSpan?.level).toBe("error");
      expect(inSpan?.message).toEqual(["Job failed Error: disk full"]);
      expect(inSpan?.properties.traceId).toEqual(expect.any(String));
      expect(inSpan?.properties.spanId).toEqual(expect.any(String));
      expect(withCause?.message).toEqual(["Program failed"]);
      expect(withCause?.properties.cause).toContain("disk full");
    }).pipe(Effect.provide(logTapeLoggerLayer)),
  );
});
