import { metrics, type Span, SpanStatusCode, trace } from "@opentelemetry/api";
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

export function startTelemetry(options: TelemetryOptions): NodeSDK {
  const sdk = new NodeSDK({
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

// ---------------------------------------------------------------------------
// MCP Server Tracing & Metrics
// ---------------------------------------------------------------------------

const tracer = trace.getTracer("mcp-server");
const meter = metrics.getMeter("mcp-server");

/** Count of MCP tool calls */
export const mcpToolCalls = meter.createCounter("mcp.tool.calls", {
  description: "Number of MCP tool calls",
  unit: "{call}",
});

/** Count of failed MCP tool calls */
export const mcpToolErrors = meter.createCounter("mcp.tool.errors", {
  description: "Number of failed MCP tool calls",
  unit: "{error}",
});

/** MCP tool execution duration histogram */
export const mcpToolDuration = meter.createHistogram("mcp.tool.duration", {
  description: "MCP tool execution duration",
  unit: "ms",
});

/** GenAI token usage counter */
export const genAiTokenUsage = meter.createCounter("gen_ai.client.token.usage", {
  description: "GenAI token usage observed by the client",
  unit: "{token}",
});

export type McpTransport = "stdio" | "sse" | "http";

export interface TraceMcpToolOptions<T> {
  toolName: string;
  sessionId?: string;
  protocolVersion?: string;
  transport: McpTransport;
  requestId?: string | number;
  attributes?: Record<string, string | number | boolean>;
  execute: () => Promise<T>;
}

/**
 * Wrap an MCP tool handler with OpenTelemetry tracing.
 *
 * Creates a span named `tools/call {toolName}` with MCP and GenAI semantic
 * convention attributes.
 */
export async function traceMcpTool<T>(options: TraceMcpToolOptions<T>): Promise<T> {
  const networkTransport = options.transport === "stdio" ? "pipe" : "tcp";

  return tracer.startActiveSpan(`tools/call ${options.toolName}`, async (span: Span) => {
    span.setAttributes({
      "mcp.method.name": "tools/call",
      "gen_ai.operation.name": "execute_tool",
      "gen_ai.tool.name": options.toolName,
      "network.transport": networkTransport,
      "network.protocol.name": options.transport === "stdio" ? "mcp" : "http",
      "app.transport": options.transport,
      ...(options.sessionId ? { "mcp.session.id": options.sessionId } : {}),
      ...(options.protocolVersion ? { "mcp.protocol.version": options.protocolVersion } : {}),
      ...(options.requestId !== undefined ? { "jsonrpc.request.id": String(options.requestId) } : {}),
      ...(options.attributes ?? {}),
    });

    try {
      const result = await options.execute();
      span.setStatus({ code: SpanStatusCode.OK });
      return result;
    } catch (error) {
      span.recordException(error as Error);
      span.setStatus({
        code: SpanStatusCode.ERROR,
        message: error instanceof Error ? error.message : String(error),
      });
      throw error;
    } finally {
      span.end();
    }
  });
}

export interface ObserveMcpToolOptions<T> {
  toolName: string;
  sessionId?: string;
  protocolVersion?: string;
  transport: McpTransport;
  requestId?: string | number;
  provider?: string;
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
  attributes?: Record<string, string | number | boolean>;
  execute: () => Promise<T>;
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
    ...(options.provider ? { "gen_ai.provider.name": options.provider } : {}),
    ...(options.model ? { "gen_ai.request.model": options.model } : {}),
  };

  const start = performance.now();

  return traceMcpTool({
    toolName: options.toolName,
    sessionId: options.sessionId,
    protocolVersion: options.protocolVersion,
    transport: options.transport,
    requestId: options.requestId,
    attributes: {
      ...(options.provider ? { "gen_ai.provider.name": options.provider } : {}),
      ...(options.model ? { "gen_ai.request.model": options.model } : {}),
      ...(options.attributes ?? {}),
    },
    execute: async () => {
      try {
        const result = await options.execute();

        mcpToolCalls.add(1, metricAttrs);
        mcpToolDuration.record(performance.now() - start, metricAttrs);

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
        mcpToolDuration.record(performance.now() - start, metricAttrs);
        throw error;
      }
    },
  });
}
