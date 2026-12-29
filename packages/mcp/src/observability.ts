import { observeMcpOperation, observeMcpTool, recordHttpResponseMetric } from "@memora/core";
import type { McpTraceCarrier, McpTransport } from "@memora/core";
import { getLogger } from "@memora/core/logger";
import { Predicate } from "effect";

type ObservationTarget = {
  extra?: unknown;
  rawInput?: unknown;
  transport?: McpTransport;
};

type McpMethodName = "prompts/get" | "resources/read" | "tools/call";

type OperationLogProperties = {
  mcp: {
    methodName: McpMethodName;
    targetName: string;
    traceContext: "absent" | "present";
    transport: McpTransport;
  };
};

const DEFAULT_MCP_PROTOCOL_VERSION = "2025-06-18";
const TRACE_CARRIER_KEYS = ["traceparent", "tracestate", "baggage"] as const;
const operationLogger = getLogger(["mcp", "observability"]);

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
        ...logProperties.mcp,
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
        ...logProperties.mcp,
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
  const carrier: McpTraceCarrier = {};

  for (const source of sources) {
    const metadata = extractMetadata(source);
    if (!metadata) {
      continue;
    }

    for (const key of TRACE_CARRIER_KEYS) {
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
        ...logProperties.mcp,
        result: "ok",
      },
    }));

    return result;
  } catch (error) {
    operationLogger.warn("mcp_operation_failed", () => ({
      ...logProperties,
      error: getSafeErrorProperties(error),
      mcp: {
        ...logProperties.mcp,
        result: "error",
      },
    }));
    throw error;
  }
}

function createOperationLogProperties(
  methodName: McpMethodName,
  targetName: string,
  transport: McpTransport,
  traceCarrier: McpTraceCarrier | undefined,
): OperationLogProperties {
  return {
    mcp: {
      methodName,
      targetName,
      traceContext: traceCarrier?.traceparent ? "present" : "absent",
      transport,
    },
  };
}

function extractMetadata(source: unknown) {
  if (Predicate.hasProperty(source, "_meta") && Predicate.isObject(source._meta)) {
    return source._meta;
  }

  if (
    Predicate.hasProperty(source, "params") &&
    Predicate.hasProperty(source.params, "_meta") &&
    Predicate.isObject(source.params._meta)
  ) {
    return source.params._meta;
  }

  return undefined;
}

function getRequestId(extra: unknown): string | number | undefined {
  const requestId = Predicate.hasProperty(extra, "requestId") ? extra.requestId : undefined;

  return typeof requestId === "string" || typeof requestId === "number" ? requestId : undefined;
}

function getSessionId(extra: unknown): string | undefined {
  const sessionId = Predicate.hasProperty(extra, "sessionId") ? extra.sessionId : undefined;

  return typeof sessionId === "string" && sessionId.trim().length > 0 ? sessionId : undefined;
}

function getMcpProtocolVersion(): string {
  return (
    process.env.MCP_PROTOCOL_VERSION?.trim() ||
    process.env.MEMORA_MCP_PROTOCOL_VERSION?.trim() ||
    DEFAULT_MCP_PROTOCOL_VERSION
  );
}

function getSafeErrorProperties(error: unknown): Record<string, string> {
  if (error instanceof Error) {
    return {
      type: error.name || "Error",
    };
  }

  return { type: "_OTHER" };
}
