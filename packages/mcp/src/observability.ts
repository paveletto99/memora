import { observeMcpOperation, observeMcpTool, recordHttpResponseMetric } from "@memora/core";
import type { McpTraceCarrier, McpTransport } from "@memora/core";
import { getLogger } from "@memora/core/logger";
import type { RequestMeta, ServerContext } from "@modelcontextprotocol/server";

/** The transport and MCP protocol version that operation spans, metrics, and logs report. */
export type McpObservationSettings = {
  readonly protocolVersion: string;
  readonly transport: McpTransport;
};

/** The part of the SDK's request context that observations read. */
export type McpRequestContext = Pick<ServerContext, "sessionId"> & {
  readonly mcpReq: Pick<ServerContext["mcpReq"], "_meta" | "id">;
};

type ObservationTarget = {
  readonly context: McpRequestContext;
  readonly settings: McpObservationSettings;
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

const TRACE_CARRIER_KEYS = ["traceparent", "tracestate", "baggage"] as const;
const operationLogger = getLogger(["mcp", "observability"]);

/**
 * Runs a tool call inside a `tools/call <tool>` span that continues the W3C trace context in the
 * request's `_meta`, records the `mcp.tool.*` and `mcp.server.operation.*` metrics, and logs its start
 * and end under `memora.mcp.observability`. An error result counts as a failed call.
 */
export async function observeRegisteredMcpTool<T>(
  options: ObservationTarget & {
    execute: () => Promise<T>;
    isErrorResult?: (result: T) => boolean;
    toolName: string;
  },
): Promise<T> {
  const traceCarrier = extractMcpTraceCarrier(options.context.mcpReq._meta);
  const { protocolVersion, transport } = options.settings;
  const logProperties = createOperationLogProperties("tools/call", options.toolName, transport, traceCarrier);

  operationLogger.info("mcp_tool_call_started", () => logProperties);

  try {
    const result = await observeMcpTool({
      execute: options.execute,
      isErrorResult: options.isErrorResult,
      protocolVersion,
      requestId: options.context.mcpReq.id,
      sessionId: getSessionId(options.context),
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

/** Runs a prompt request inside a `prompts/get <prompt>` span, as `observeRegisteredMcpResource` does. */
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

/**
 * Runs a resource read inside a `resources/read <resource>` span that continues the W3C trace context
 * in the request's `_meta`, records the `mcp.server.operation.*` metrics, and logs its start and end
 * under `memora.mcp.observability`. A thrown error counts as a failed read.
 */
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

/** The W3C trace context (`traceparent`, `tracestate`, `baggage`) a request carries in its `_meta`. */
export function extractMcpTraceCarrier(meta: RequestMeta | undefined): McpTraceCarrier | undefined {
  const carrier: McpTraceCarrier = {};

  for (const key of TRACE_CARRIER_KEYS) {
    const value = meta?.[key];
    if (typeof value === "string" && value.trim().length > 0) {
      carrier[key] = value;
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
  const traceCarrier = extractMcpTraceCarrier(options.context.mcpReq._meta);
  const { protocolVersion, transport } = options.settings;
  const logProperties = createOperationLogProperties(options.methodName, options.targetName, transport, traceCarrier);

  operationLogger.info("mcp_operation_started", () => logProperties);

  try {
    const result = await observeMcpOperation({
      attributes: options.methodName === "prompts/get" ? { "gen_ai.prompt.name": options.targetName } : undefined,
      execute: options.execute,
      methodName: options.methodName,
      protocolVersion,
      requestId: options.context.mcpReq.id,
      sessionId: getSessionId(options.context),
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

function getSessionId(context: McpRequestContext): string | undefined {
  const { sessionId } = context;

  return sessionId !== undefined && sessionId.trim().length > 0 ? sessionId : undefined;
}

function getSafeErrorProperties(error: unknown): { readonly type: string } {
  if (error instanceof Error) {
    return {
      type: error.name || "Error",
    };
  }

  return { type: "_OTHER" };
}
