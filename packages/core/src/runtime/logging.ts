import { getLogger } from "@logtape/logtape";
import type { Logger as LogTapeLogger, LogRecord } from "@logtape/logtape";
import { Array as Arr, Cause, Context, Effect, Layer, Logger, Predicate, References, Tracer } from "effect";
import type { LogLevel } from "effect";

/**
 * Log annotation that selects the LogTape category below `memora`, as a dotted path:
 * `Effect.annotateLogs(LOG_CATEGORY, "worker.entrypoint")` logs to `memora.worker.entrypoint`.
 */
export const LOG_CATEGORY = "logCategory";

const ROOT_CATEGORY = "memora";

/**
 * Effect logger that forwards to LogTape, so Effect logs share the console (stderr JSON lines) and
 * OpenTelemetry sinks configured by `initializeLogger`. Annotations become record properties and the
 * current span's trace and span IDs are attached for correlation.
 */
export const logTapeLogger = Logger.make(({ cause, date, fiber, logLevel, message }) => {
  const annotations = fiber.getRef(References.CurrentLogAnnotations);
  const category = annotations[LOG_CATEGORY];
  const logger = getLogger(
    Predicate.isString(category) && category.length > 0 ? [ROOT_CATEGORY, ...category.split(".")] : [ROOT_CATEGORY],
  );
  const properties: LogRecord["properties"] = {};

  for (const [key, value] of Object.entries(annotations)) {
    if (key !== LOG_CATEGORY) {
      properties[key] = value;
    }
  }

  const spans = fiber.getRef(References.CurrentLogSpans);
  if (spans.length > 0) {
    properties.logSpans = Object.fromEntries(spans.map(([label, startedAt]) => [label, date.getTime() - startedAt]));
  }

  if (cause.reasons.length > 0) {
    properties.cause = Cause.pretty(cause);
  }

  const span = Context.getOrUndefined(fiber.context, Tracer.ParentSpan);
  if (span) {
    properties.traceId = span.traceId;
    properties.spanId = span.spanId;
  }

  writeRecord(logger, logLevel, formatMessage(message), properties);
});

/**
 * Replaces Effect's default logger with the LogTape bridge. The minimum level is opened to `All`
 * so LogTape's configured level (LOG_LEVEL) is the only filter.
 */
export const logTapeLoggerLayer: Layer.Layer<never> = Layer.mergeAll(
  Logger.layer([logTapeLogger]),
  Layer.succeed(References.MinimumLogLevel, "All"),
);

function writeRecord(
  logger: LogTapeLogger,
  logLevel: LogLevel.LogLevel,
  message: string,
  properties: LogRecord["properties"],
): void {
  switch (logLevel) {
    case "All":
    case "Trace":
      logger.trace(message, properties);
      return;
    case "Debug":
      logger.debug(message, properties);
      return;
    case "Info":
      logger.info(message, properties);
      return;
    case "Warn":
      logger.warning(message, properties);
      return;
    case "Error":
      logger.error(message, properties);
      return;
    case "Fatal":
      logger.fatal(message, properties);
      return;
    case "None":
      return;
  }
}

// LogTape parses messages as templates (`{name}` reads a property), so literal braces are doubled.
function formatMessage(message: unknown): string {
  return Arr.ensure(message).map(formatMessagePart).join(" ").replaceAll("{", "{{").replaceAll("}", "}}");
}

function formatMessagePart(part: unknown): string {
  if (Predicate.isString(part)) {
    return part;
  }

  if (Predicate.isError(part)) {
    return `${part.name}: ${part.message}`;
  }

  try {
    return JSON.stringify(part) ?? String(part);
  } catch {
    return String(part);
  }
}

/** Runs `effect` with its logs written under `memora.<category>`. */
export function withLogCategory(category: string) {
  return <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
    Effect.annotateLogs(effect, LOG_CATEGORY, category);
}
