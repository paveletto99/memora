import { metrics, context as otelContext, propagation, SpanKind, SpanStatusCode, trace } from "@opentelemetry/api";
import type { MeterProvider, Span } from "@opentelemetry/api";

// Tracing and metric helpers for the MCP server, its HTTP transport, and the worker. They use only the
// OpenTelemetry API so that importing them does not load the SDK, which observabilityLayer starts on
// demand.

const tracer = trace.getTracer("mcp-server");

const TRACE_CONTEXT_KEYS = ["traceparent", "tracestate", "baggage"] as const;

type Instruments = ReturnType<typeof createInstruments>;

function createInstruments(provider: MeterProvider) {
  const meter = provider.getMeter("mcp-server");
  const workerMeter = provider.getMeter("worker");

  return {
    /** Count of MCP tool calls */
    mcpToolCalls: meter.createCounter("mcp.tool.calls", {
      description: "Number of MCP tool calls",
      unit: "{call}",
    }),
    /** Count of failed MCP tool calls */
    mcpToolErrors: meter.createCounter("mcp.tool.errors", {
      description: "Number of failed MCP tool calls",
      unit: "{error}",
    }),
    /** MCP tool execution duration histogram */
    mcpToolDuration: meter.createHistogram("mcp.tool.duration", {
      description: "MCP tool execution duration",
      unit: "ms",
    }),
    mcpServerOperationCalls: meter.createCounter("mcp.server.operation.calls", {
      description: "Number of MCP server operations",
      unit: "{operation}",
    }),
    mcpServerOperationErrors: meter.createCounter("mcp.server.operation.errors", {
      description: "Number of failed MCP server operations",
      unit: "{error}",
    }),
    mcpServerOperationDuration: meter.createHistogram("mcp.server.operation.duration", {
      description: "MCP server operation duration",
      unit: "ms",
    }),
    serverResponses: meter.createCounter("app.server.response", {
      description: "Count of tracked HTTP responses",
      unit: "{response}",
    }),
    /** GenAI token usage counter */
    genAiTokenUsage: meter.createCounter("gen_ai.client.token.usage", {
      description: "GenAI token usage observed by the client",
      unit: "{token}",
    }),
    workerJobRuns: workerMeter.createCounter("worker.job.runs", {
      description: "Number of worker jobs executed",
      unit: "{job}",
    }),
    workerJobDuration: workerMeter.createHistogram("worker.job.duration", {
      description: "Worker job execution duration",
      unit: "ms",
    }),
  };
}

let currentInstruments: { instruments: Instruments; provider: MeterProvider } | undefined;

/**
 * The metric instruments of the global MeterProvider registered now. The OpenTelemetry API has no
 * proxy meter: a meter taken before the SDK registers its provider stays a no-op, and this module
 * loads before entry points start the SDK. Instruments are therefore created on first use, and again
 * whenever a different provider is registered.
 */
function instruments(): Instruments {
  const provider = metrics.getMeterProvider();

  if (currentInstruments?.provider !== provider) {
    currentInstruments = { instruments: createInstruments(provider), provider };
  }

  return currentInstruments.instruments;
}

export type WorkerJobMetricInput = {
  durationMs: number;
  jobType: string;
  status: "failed" | "succeeded";
};

export type McpTransport = "stdio" | "sse" | "http";

export type McpTraceCarrier = Partial<Record<(typeof TRACE_CONTEXT_KEYS)[number], string>>;

export type McpObservationAttributes = Record<string, string | number | boolean>;

type McpOperationMetadata = Omit<ObserveMcpOperationOptions<unknown>, "execute" | "isErrorResult" | "traceCarrier">;

export interface ObserveMcpOperationOptions<T> {
  attributes?: McpObservationAttributes;
  execute: () => Promise<T>;
  isErrorResult?: (result: T) => boolean;
  methodName: string;
  protocolVersion?: string;
  requestId?: string | number;
  sessionId?: string;
  targetName?: string;
  traceCarrier?: McpTraceCarrier;
  transport: McpTransport;
}

export interface TraceMcpToolOptions<T> {
  toolName: string;
  sessionId?: string;
  protocolVersion?: string;
  transport: McpTransport;
  requestId?: string | number;
  traceCarrier?: McpTraceCarrier;
  attributes?: Record<string, string | number | boolean>;
  execute: () => Promise<T>;
  isErrorResult?: (result: T) => boolean;
}

/**
 * Wrap an MCP tool handler with OpenTelemetry tracing.
 *
 * Creates a span named `tools/call {toolName}` with MCP and GenAI semantic
 * convention attributes.
 */
export async function traceMcpTool<T>(options: TraceMcpToolOptions<T>): Promise<T> {
  return observeMcpOperation({
    attributes: {
      "gen_ai.operation.name": "execute_tool",
      "gen_ai.tool.name": options.toolName,
      ...(options.attributes ?? {}),
    },
    execute: options.execute,
    methodName: "tools/call",
    protocolVersion: options.protocolVersion,
    requestId: options.requestId,
    sessionId: options.sessionId,
    targetName: options.toolName,
    traceCarrier: options.traceCarrier,
    transport: options.transport,
    isErrorResult: options.isErrorResult,
  });
}

export async function observeMcpOperation<T>(options: ObserveMcpOperationOptions<T>): Promise<T> {
  const spanAttributes = buildMcpSpanAttributes(options);
  const metricAttributes = buildMcpMetricAttributes(options);
  const parentContext = extractMcpTraceContext(options.traceCarrier);
  const start = performance.now();
  const { mcpServerOperationCalls, mcpServerOperationDuration, mcpServerOperationErrors } = instruments();

  mcpServerOperationCalls.add(1, metricAttributes);

  return otelContext.with(parentContext, () =>
    tracer.startActiveSpan(
      createMcpSpanName(options.methodName, options.targetName),
      {
        attributes: spanAttributes,
        kind: SpanKind.SERVER,
      },
      async (span: Span) => {
        try {
          const result = await options.execute();
          if (options.isErrorResult?.(result)) {
            span.setAttribute("error.type", "McpErrorResult");
            span.setStatus({ code: SpanStatusCode.ERROR, message: "MCP operation returned an error result." });
            mcpServerOperationErrors.add(1, metricAttributes);
          } else {
            span.setStatus({ code: SpanStatusCode.OK });
          }

          return result;
        } catch (error) {
          const errorType = getSafeErrorType(error);
          span.setAttribute("error.type", errorType);
          span.recordException(error instanceof Error ? error : String(error));
          span.setStatus({
            code: SpanStatusCode.ERROR,
            message: error instanceof Error ? error.message : String(error),
          });
          mcpServerOperationErrors.add(1, metricAttributes);
          throw error;
        } finally {
          mcpServerOperationDuration.record(performance.now() - start, metricAttributes);
          span.end();
        }
      },
    ),
  );
}

export interface ObserveMcpToolOptions<T> {
  toolName: string;
  sessionId?: string;
  protocolVersion?: string;
  transport: McpTransport;
  requestId?: string | number;
  traceCarrier?: McpTraceCarrier;
  provider?: string;
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
  attributes?: Record<string, string | number | boolean>;
  execute: () => Promise<T>;
  isErrorResult?: (result: T) => boolean;
}

/**
 * Wrap an MCP tool handler with both tracing and metrics.
 *
 * Records:
 * - `mcp.tool.calls` counter
 * - `mcp.tool.errors` counter (on failure)
 * - `mcp.tool.duration` histogram
 * - `gen_ai.client.token.usage` counter (if tokens provided)
 */
export async function observeMcpTool<T>(options: ObserveMcpToolOptions<T>): Promise<T> {
  const metricAttrs: Record<string, string> = {
    "gen_ai.tool.name": options.toolName,
    "app.transport": options.transport,
    ...(options.provider ? { "gen_ai.provider.name": options.provider } : null),
    ...(options.model ? { "gen_ai.request.model": options.model } : null),
  };

  const start = performance.now();
  const { genAiTokenUsage, mcpToolCalls, mcpToolDuration, mcpToolErrors } = instruments();
  mcpToolCalls.add(1, metricAttrs);

  try {
    const result = await traceMcpTool({
      toolName: options.toolName,
      sessionId: options.sessionId,
      protocolVersion: options.protocolVersion,
      transport: options.transport,
      requestId: options.requestId,
      traceCarrier: options.traceCarrier,
      attributes: {
        ...(options.provider ? { "gen_ai.provider.name": options.provider } : null),
        ...(options.model ? { "gen_ai.request.model": options.model } : null),
        ...(options.attributes ?? {}),
      },
      execute: options.execute,
      isErrorResult: options.isErrorResult,
    });

    if (options.isErrorResult?.(result)) {
      mcpToolErrors.add(1, metricAttrs);
    }

    if (typeof options.inputTokens === "number") {
      genAiTokenUsage.add(options.inputTokens, {
        ...metricAttrs,
        "gen_ai.token.type": "input",
      });
    }

    if (typeof options.outputTokens === "number") {
      genAiTokenUsage.add(options.outputTokens, {
        ...metricAttrs,
        "gen_ai.token.type": "output",
      });
    }

    return result;
  } catch (error) {
    mcpToolErrors.add(1, metricAttrs);
    throw error;
  } finally {
    mcpToolDuration.record(performance.now() - start, metricAttrs);
  }
}

export type HttpResponseMetricInput = {
  method: string;
  route: string;
  routeGroup: string;
  statusCode: number;
};

export function recordHttpResponseMetric(input: HttpResponseMetricInput): void {
  instruments().serverResponses.add(1, {
    "http.request.method": input.method,
    "http.route": input.route,
    "http.response.status_code": input.statusCode,
    "app.response.status_class": toStatusClass(input.statusCode),
    "app.route.group": input.routeGroup,
  });
}

export function recordWorkerJobMetric(input: WorkerJobMetricInput): void {
  const attributes = {
    "worker.job.status": input.status,
    "worker.job.type": input.jobType,
  };

  const { workerJobDuration, workerJobRuns } = instruments();

  workerJobRuns.add(1, attributes);
  workerJobDuration.record(input.durationMs, attributes);
}

export function extractMcpTraceContext(carrier: McpTraceCarrier | undefined) {
  if (!carrier) {
    return otelContext.active();
  }

  const traceContextCarrier: Record<string, string> = {};

  for (const key of TRACE_CONTEXT_KEYS) {
    const value = carrier[key];
    if (typeof value === "string") {
      traceContextCarrier[key] = value;
    }
  }

  if (Object.keys(traceContextCarrier).length === 0) {
    return otelContext.active();
  }

  return propagation.extract(otelContext.active(), traceContextCarrier);
}

function buildMcpSpanAttributes(options: McpOperationMetadata): McpObservationAttributes {
  const networkTransport = options.transport === "stdio" ? "pipe" : "tcp";

  return {
    "mcp.method.name": options.methodName,
    "network.transport": networkTransport,
    "network.protocol.name": options.transport === "stdio" ? "mcp" : "http",
    "app.transport": options.transport,
    ...(options.sessionId ? { "mcp.session.id": options.sessionId } : null),
    ...(options.protocolVersion ? { "mcp.protocol.version": options.protocolVersion } : null),
    ...(options.requestId !== undefined ? { "jsonrpc.request.id": String(options.requestId) } : null),
    ...(options.attributes ?? {}),
  };
}

function buildMcpMetricAttributes(options: McpOperationMetadata): McpObservationAttributes {
  return {
    "mcp.method.name": options.methodName,
    "app.transport": options.transport,
    ...(typeof options.attributes?.["gen_ai.tool.name"] === "string"
      ? { "gen_ai.tool.name": options.attributes["gen_ai.tool.name"] }
      : null),
    ...(typeof options.attributes?.["gen_ai.prompt.name"] === "string"
      ? { "gen_ai.prompt.name": options.attributes["gen_ai.prompt.name"] }
      : null),
  };
}

function createMcpSpanName(methodName: string, targetName: string | undefined): string {
  return targetName ? `${methodName} ${targetName}` : methodName;
}

function getSafeErrorType(error: unknown): string {
  if (error instanceof Error && error.name) {
    return error.name;
  }

  return "_OTHER";
}

function toStatusClass(statusCode: number): "1xx" | "2xx" | "3xx" | "4xx" | "5xx" {
  const statusClass = Math.floor(statusCode / 100);

  if (statusClass === 1) {
    return "1xx";
  }

  if (statusClass === 2) {
    return "2xx";
  }

  if (statusClass === 3) {
    return "3xx";
  }

  if (statusClass === 4) {
    return "4xx";
  }

  return "5xx";
}
