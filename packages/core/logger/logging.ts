/**
 * Logging and telemetry utilities.
 *
 * Provides centralized LogTape configuration with JSON console output and OTEL
 * export so callers can emit structured logs through a single interface.
 */
import {
  configure,
  dispose,
  getConfig,
  getConsoleSink,
  getJsonLinesFormatter,
  getLogger as getLogTapeLogger,
  parseLogLevel,
} from "@logtape/logtape";
import type { Logger, LogLevel, LogRecord } from "@logtape/logtape";
import { getOpenTelemetrySink } from "@logtape/otel";

const ROOT_LOG_CATEGORY = ["memora"] as const;

type SinkId = "console" | "otel";

export interface LoggerInitializationOptions {
  serviceName?: string;
}

// Invariant: every log level routes through `console.error` so LogTape's
// console sink writes to stderr, never stdout. The MCP stdio transport
// reserves stdout for JSON-RPC frames — any non-JSON-RPC line on stdout
// (LogTape records carry `@timestamp`/`level`/`message`/`logger`/`properties`,
// not `jsonrpc`/`id`/`method`) fails client framing and closes the transport.
// Severity is preserved inside the JSON record (e.g. `"level":"INFO"`); this
// map only controls which `console.*` method is called. Do not promote levels
// back to `console.info`/`console.debug` — Node sends those to stdout and
// re-introduces the stdio disconnect bug fixed in #922.
const STDERR_CONSOLE_LEVEL_MAP = {
  trace: "error",
  debug: "error",
  info: "error",
  warning: "error",
  error: "error",
  fatal: "error",
} as const;

let loggingConfigured = false;
let loggingConfigurationPromise: Promise<void> | null = null;
let configuredServiceName: string | null = null;

function resolveLowestLevel(): LogLevel {
  const envLevel = typeof process !== "undefined" ? process.env.LOG_LEVEL : undefined;

  if (envLevel) {
    try {
      return parseLogLevel(envLevel);
    } catch {
      // Fall through to default level when parsing fails.
    }
  }

  return typeof process !== "undefined" && process.env.NODE_ENV === "development" ? "debug" : "info";
}

function resolveServiceName(options: LoggerInitializationOptions): string {
  const explicitServiceName = options.serviceName?.trim();

  if (explicitServiceName) {
    return explicitServiceName;
  }

  const envServiceName =
    typeof process !== "undefined"
      ? process.env.OTEL_SERVICE_NAME?.trim() || process.env.MEMORA_SERVICE_NAME?.trim()
      : undefined;

  return envServiceName && envServiceName.length > 0 ? envServiceName : "memora";
}

export async function initializeLogger(options: LoggerInitializationOptions = {}): Promise<void> {
  const serviceName = resolveServiceName(options);

  if (configuredServiceName && configuredServiceName !== serviceName) {
    throw new Error(
      `Logger already initialized for OTEL service ${configuredServiceName}; cannot reinitialize for ${serviceName}.`,
    );
  }

  if (loggingConfigured) {
    return;
  }

  if (loggingConfigurationPromise) {
    await loggingConfigurationPromise;
    return;
  }

  configuredServiceName = serviceName;

  const consoleSink = getConsoleSink({
    formatter: getJsonLinesFormatter(),
    levelMap: STDERR_CONSOLE_LEVEL_MAP,
  });
  const otelSink = getOpenTelemetrySink({
    serviceName,
    otlpExporterConfig: {
      url: resolveOtlpLogEndpoint(),
      headers: { "x-api-key": process.env.OTEL_EXPORTER_OTLP_LOGS_API_KEY ?? "" },
    },
  });

  loggingConfigurationPromise = configure<SinkId, never>({
    reset: getConfig() !== null,
    sinks: {
      console: consoleSink,
      otel: otelSink,
    },
    loggers: [
      {
        category: [...ROOT_LOG_CATEGORY],
        sinks: ["console", "otel"],
        lowestLevel: resolveLowestLevel(),
      },
      {
        category: ["logtape", "meta"],
        sinks: ["console"],
        lowestLevel: "warning",
      },
      {
        category: "logtape",
        sinks: ["console"],
        lowestLevel: "error",
      },
    ],
  })
    .then(() => {
      loggingConfigured = true;
    })
    .catch((error: unknown) => {
      configuredServiceName = null;
      loggingConfigurationPromise = null;
      throw error;
    });

  await loggingConfigurationPromise;
}

/**
 * Flushes and closes the LogTape sinks (including the OpenTelemetry exporter) and forgets the
 * configuration, so a later `initializeLogger` call configures from scratch.
 */
export async function disposeLogger(): Promise<void> {
  if (loggingConfigurationPromise) {
    await loggingConfigurationPromise.catch(() => undefined);
  }

  loggingConfigured = false;
  loggingConfigurationPromise = null;
  configuredServiceName = null;
  await dispose();
}

function resolveOtlpLogEndpoint(): string {
  const logsEndpoint = process.env.OTEL_EXPORTER_OTLP_LOGS_ENDPOINT;

  if (logsEndpoint) {
    return normalizeOtlpLogEndpoint(logsEndpoint, { appendSignalPath: false });
  }

  const endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT;

  if (endpoint) {
    return normalizeOtlpLogEndpoint(endpoint, { appendSignalPath: true });
  }

  return usesOtlpHttpProtocol() ? "http://localhost:4318/v1/logs" : "http://localhost:4317";
}

function normalizeOtlpLogEndpoint(endpoint: string, options: { appendSignalPath: boolean }): string {
  const trimmedEndpoint = endpoint.trim().replace(/\/+$/, "");

  if (!usesOtlpHttpProtocol()) {
    return trimmedEndpoint;
  }

  if (trimmedEndpoint.endsWith("/v1/logs")) {
    return trimmedEndpoint;
  }

  if (!options.appendSignalPath) {
    try {
      const parsedEndpoint = new URL(trimmedEndpoint);

      if (parsedEndpoint.pathname !== "" && parsedEndpoint.pathname !== "/") {
        return trimmedEndpoint;
      }
    } catch {
      return trimmedEndpoint;
    }
  }

  return `${trimmedEndpoint}/v1/logs`;
}

function usesOtlpHttpProtocol(): boolean {
  const protocol = process.env.OTEL_EXPORTER_OTLP_LOGS_PROTOCOL ?? process.env.OTEL_EXPORTER_OTLP_PROTOCOL;

  return protocol === "http/json" || protocol === "http/protobuf";
}

// Structured log fields: whatever LogTape accepts as record properties.
export type LogContext = LogRecord["properties"];

export type LogContexts = Record<string, LogContext>;

export interface BaseLogOptions {
  contexts?: LogContexts;
  extra?: LogContext;
  loggerScope?: string | ReadonlyArray<string>;
}

export type LogOptions = BaseLogOptions;

export function getLogger(scope: string | ReadonlyArray<string>, defaults?: LogContext): Logger {
  const category = typeof scope === "string" ? [scope] : scope;
  const logger = getLogTapeLogger([...ROOT_LOG_CATEGORY, ...category]);

  return defaults ? logger.with(defaults) : logger;
}
interface ParsedBaseOptions {
  contexts?: LogContexts;
  extra?: LogContext;
  loggerScope?: string | ReadonlyArray<string>;
}

interface SerializedError {
  message: string;
  name?: string;
  stack?: string;
  cause?: SerializedError;
}

function isRecord(value: unknown): value is LogContext {
  return typeof value === "object" && value !== null;
}

function isLogContexts(value: unknown): value is LogContexts {
  if (!isRecord(value)) {
    return false;
  }

  return Object.values(value).every((entry) => isRecord(entry));
}

function isBaseLogOptionsCandidate(value: unknown): value is BaseLogOptions {
  if (!isRecord(value)) {
    return false;
  }

  if ("extra" in value || "loggerScope" in value) {
    return true;
  }

  if ("contexts" in value) {
    const contexts = (value as { contexts?: unknown }).contexts;
    return contexts === undefined || isLogContexts(contexts);
  }

  return false;
}

function parseBaseOptions(contextsOrOptions?: LogContexts | BaseLogOptions): ParsedBaseOptions {
  if (isBaseLogOptionsCandidate(contextsOrOptions)) {
    const { contexts, extra, loggerScope } = contextsOrOptions;
    return {
      contexts,
      extra,
      loggerScope,
    };
  }

  if (isLogContexts(contextsOrOptions)) {
    return { contexts: contextsOrOptions };
  }

  return {};
}

function parseLogOptions(contextsOrOptions?: LogContexts | LogOptions): LogOptions {
  return parseBaseOptions(contextsOrOptions);
}

function safeJsonStringify(value: unknown): string | undefined {
  try {
    return JSON.stringify(value);
  } catch {
    return undefined;
  }
}

function truncate(text: string, maxLength = 1024): string {
  if (text.length <= maxLength) {
    return text;
  }

  return `${text.slice(0, maxLength - 1)}…`;
}

function coerceMessage(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }

  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
    return value.toString();
  }

  if (value === null || value === undefined) {
    return String(value);
  }

  const json = safeJsonStringify(value);
  if (json) {
    return truncate(json);
  }

  return Object.prototype.toString.call(value);
}

function serializeError(value: unknown, depth = 0): SerializedError {
  if (value instanceof Error) {
    const serialized: SerializedError = {
      message: value.message,
    };

    if (value.name && value.name !== "Error") {
      serialized.name = value.name;
    }

    if (typeof value.stack === "string") {
      serialized.stack = value.stack;
    }

    const hasCause = "cause" in (value as { cause?: unknown }) && (value as { cause?: unknown }).cause !== undefined;

    if (hasCause && depth < 3) {
      const cause = (value as { cause?: unknown }).cause;
      serialized.cause = serializeError(cause, depth + 1);
    }

    return serialized;
  }

  return { message: coerceMessage(value) };
}

export const logger = getLogger([]);

const DEFAULT_LOGGER_SCOPE: ReadonlyArray<string> = [];

function buildLogProperties(
  level: LogLevel,
  options: ParsedBaseOptions,
  serializedError?: SerializedError,
): LogContext {
  const properties: LogContext = {
    severity: level,
  };

  if (serializedError) {
    properties.error = serializedError;
  }

  if (options.extra) {
    // Sanitize extra properties to prevent injection of protected properties
    const protectedKeys = new Set(["severity", "error", "sentryContexts"]);
    const sanitizedExtra: LogContext = {};

    for (const [key, value] of Object.entries(options.extra)) {
      if (!protectedKeys.has(key)) {
        sanitizedExtra[key] = value;
      }
    }

    Object.assign(properties, sanitizedExtra);
  }

  if (options.contexts) {
    properties.contexts = options.contexts;
  }

  return properties;
}

function logWithLevel(level: LogLevel, value: unknown, contextsOrOptions?: LogContexts | LogOptions): void {
  const options = parseLogOptions(contextsOrOptions);
  const serializedError = value instanceof Error ? serializeError(value) : undefined;
  const message = serializedError ? serializedError.message : coerceMessage(value);
  const scope = options.loggerScope ?? DEFAULT_LOGGER_SCOPE;
  const scopedLogger = getLogger(scope, { severity: level });

  const properties = buildLogProperties(level, options, serializedError);

  switch (level) {
    case "trace":
      scopedLogger.trace(message, () => properties);
      break;
    case "debug":
      scopedLogger.debug(message, () => properties);
      break;
    case "info":
      scopedLogger.info(message, () => properties);
      break;
    case "warning":
      scopedLogger.warn(message, () => properties);
      break;
    case "error":
      scopedLogger.error(message, () => properties);
      break;
    case "fatal":
      scopedLogger.fatal(message, () => properties);
      break;
    default:
      scopedLogger.info(message, () => properties);
  }
}

export function logDebug(value: unknown, contextsOrOptions?: LogContexts | LogOptions): void {
  logWithLevel("debug", value, contextsOrOptions);
}

export function logInfo(value: unknown, contextsOrOptions?: LogContexts | LogOptions): void {
  logWithLevel("info", value, contextsOrOptions);
}

export function logWarn(value: unknown, contextsOrOptions?: LogContexts | LogOptions): void {
  logWithLevel("warning", value, contextsOrOptions);
}

export function logError(value: unknown, contextsOrOptions?: LogContexts | LogOptions): void {
  logWithLevel("error", value, contextsOrOptions);
}
