import { observeMcpOperation, observeMcpTool, recordHttpResponseMetric } from "@memora/core";
import type { McpTraceCarrier, McpTransport } from "@memora/core";
import { getLogger } from "@memora/core/logger";
import { startTelemetry } from "@memora/core/telemetry";

type McpRequestExtra = {
  _meta?: Record<string, unknown>;
  requestId?: string | number;
  sessionId?: string;
};

type ObservationTarget = {
  extra?: unknown;
  rawInput?: unknown;
  transport?: McpTransport;
};

const DEFAULT_SERVICE_NAME = "apps-mcp";
const DEFAULT_MCP_PROTOCOL_VERSION = "2025-06-18";
const operationLogger = getLogger(["mcp", "observability"]);

export type StartMcpTelemetryOptions = {
  serviceName?: string;
  serviceVersion?: string;
};

export function startMcpTelemetry(options: StartMcpTelemetryOptions = {}): void {
  if (process.env.MEMORA_MCP_TELEMETRY_ENABLED === "false") {
    return;
  }

  startTelemetry({
    serviceName: resolveMcpServiceName(options.serviceName),
    serviceVersion: options.serviceVersion ?? process.env.npm_package_version ?? "0.0.0",
  });
}

export function resolveMcpServiceName(serviceName?: string): string {
  return (
    serviceName?.trim() ||
    process.env.OTEL_SERVICE_NAME?.trim() ||
    process.env.MEMORA_MCP_SERVICE_NAME?.trim() ||
    DEFAULT_SERVICE_NAME
  );
}

export function resolveMcpTransport(transport?: McpTransport): McpTransport {
  if (transport) {
    return transport;
  }

  const envTransport = process.env.MEMORA_MCP_TRANSPORT ?? process.env.MCP_TRANSPORT;

  if (envTransport === "http" || envTransport === "sse" || envTransport === "stdio") {
    return envTransport;
  }

  if (envTransport === "tcp") {
    return "http";
  }

  return "stdio";
}

export async function observeRegisteredMcpTool<T>(
  options: ObservationTarget & {
    execute: () => Promise<T>;
    isErrorResult?: (result: T) => boolean;
    toolName: string;
  },
): Promise<T> {
  const traceCarrier = extractMcpTraceCarrier(options.extra, options.rawInput);
  const transport = resolveMcpTransport(options.transport);
  const logProperties = createOperationLogProperties("tools/call", options.toolName, transport, traceCarrier);

  operationLogger.info("mcp_tool_call_started", () => logProperties);

  try {
    const result = await observeMcpTool({
      execute: options.execute,
      isErrorResult: options.isErrorResult,
      protocolVersion: getMcpProtocolVersion(),
      requestId: getRequestId(options.extra),
      sessionId: getSessionId(options.extra),
      toolName: options.toolName,
      traceCarrier,
      transport,
    });

    const isErrorResult = options.isErrorResult?.(result) ?? false;
    const completedProperties = () => ({
      ...logProperties,
      mcp: {
        ...readLogMcpObject(logProperties),
        result: isErrorResult ? "error" : "ok",
      },
    });

    if (isErrorResult) {
      operationLogger.warn("mcp_tool_call_completed", completedProperties);
    } else {
      operationLogger.info("mcp_tool_call_completed", completedProperties);
    }

    return result;
  } catch (error) {
    operationLogger.warn("mcp_tool_call_failed", () => ({
      ...logProperties,
      error: getSafeErrorProperties(error),
      mcp: {
        ...readLogMcpObject(logProperties),
        result: "error",
      },
    }));
    throw error;
  }
}

export async function observeRegisteredMcpPrompt<T>(
  options: ObservationTarget & {
    execute: () => Promise<T>;
    promptName: string;
  },
): Promise<T> {
  return observeRegisteredMcpOperation({
    ...options,
    methodName: "prompts/get",
    targetName: options.promptName,
  });
}

export async function observeRegisteredMcpResource<T>(
  options: ObservationTarget & {
    execute: () => Promise<T>;
    resourceName: string;
  },
): Promise<T> {
  return observeRegisteredMcpOperation({
    ...options,
    methodName: "resources/read",
    targetName: options.resourceName,
  });
}

export function recordMcpHttpResponse(input: {
  method: string;
  route: string;
  routeGroup: string;
  statusCode: number;
}): void {
  recordHttpResponseMetric(input);
}

export function extractMcpTraceCarrier(...sources: Array<unknown>): McpTraceCarrier | undefined {
  const carrier: Record<string, string> = {};

  for (const source of sources) {
    const metadata = extractMetadata(source);
    if (!metadata) {
      continue;
    }

    for (const key of ["traceparent", "tracestate", "baggage"] as const) {
      const value = metadata[key];
      if (typeof value === "string" && value.trim().length > 0) {
        carrier[key] = value;
      }
    }
  }

  return Object.keys(carrier).length > 0 ? carrier : undefined;
}

async function observeRegisteredMcpOperation<T>(
  options: ObservationTarget & {
    execute: () => Promise<T>;
    methodName: "prompts/get" | "resources/read";
    targetName: string;
  },
): Promise<T> {
  const traceCarrier = extractMcpTraceCarrier(options.extra, options.rawInput);
  const transport = resolveMcpTransport(options.transport);
  const logProperties = createOperationLogProperties(options.methodName, options.targetName, transport, traceCarrier);

  operationLogger.info("mcp_operation_started", () => logProperties);

  try {
    const result = await observeMcpOperation({
      attributes: options.methodName === "prompts/get" ? { "gen_ai.prompt.name": options.targetName } : undefined,
      execute: options.execute,
      methodName: options.methodName,
      protocolVersion: getMcpProtocolVersion(),
      requestId: getRequestId(options.extra),
      sessionId: getSessionId(options.extra),
      targetName: options.targetName,
      traceCarrier,
      transport,
    });

    operationLogger.info("mcp_operation_completed", () => ({
      ...logProperties,
      mcp: {
        ...readLogMcpObject(logProperties),
        result: "ok",
      },
    }));

    return result;
  } catch (error) {
    operationLogger.warn("mcp_operation_failed", () => ({
      ...logProperties,
      error: getSafeErrorProperties(error),
      mcp: {
        ...readLogMcpObject(logProperties),
        result: "error",
      },
    }));
    throw error;
  }
}

function createOperationLogProperties(
  methodName: "prompts/get" | "resources/read" | "tools/call",
  targetName: string,
  transport: McpTransport,
  traceCarrier: McpTraceCarrier | undefined,
): Record<string, unknown> {
  return {
    mcp: {
      methodName,
      targetName,
      traceContext: traceCarrier?.traceparent ? "present" : "absent",
      transport,
    },
  };
}

function readLogMcpObject(properties: Record<string, unknown>): Record<string, unknown> {
  return isRecord(properties.mcp) ? properties.mcp : {};
}

function extractMetadata(source: unknown): Record<string, unknown> | undefined {
  if (!isRecord(source)) {
    return undefined;
  }

  if (isRecord(source._meta)) {
    return source._meta;
  }

  if (isRecord(source.params) && isRecord(source.params._meta)) {
    return source.params._meta;
  }

  return undefined;
}

function getRequestId(extra: unknown): string | number | undefined {
  const requestId = asMcpRequestExtra(extra)?.requestId;

  return typeof requestId === "string" || typeof requestId === "number" ? requestId : undefined;
}

function getSessionId(extra: unknown): string | undefined {
  const sessionId = asMcpRequestExtra(extra)?.sessionId;

  return typeof sessionId === "string" && sessionId.trim().length > 0 ? sessionId : undefined;
}

function getMcpProtocolVersion(): string {
  return (
    process.env.MCP_PROTOCOL_VERSION?.trim() ||
    process.env.MEMORA_MCP_PROTOCOL_VERSION?.trim() ||
    DEFAULT_MCP_PROTOCOL_VERSION
  );
}

function asMcpRequestExtra(value: unknown): McpRequestExtra | undefined {
  return isRecord(value) ? value : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function getSafeErrorProperties(error: unknown): Record<string, string> {
  if (error instanceof Error) {
    return {
      type: error.name || "Error",
    };
  }

  return { type: "_OTHER" };
}
