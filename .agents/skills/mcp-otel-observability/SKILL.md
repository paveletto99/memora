---
name: mcp-otel-observability
description: Use when instrumenting MCP clients/servers or Node.js services with OpenTelemetry traces, metrics, logs, GenAI semantic conventions, MCP semantic conventions, OTLP gRPC, Aspire Dashboard, LogTape, or custom low-cardinality metrics.
---

# MCP + Node.js OpenTelemetry Observability Skill

Use this skill when the task involves adding, reviewing, or fixing observability for:
- MCP servers, MCP clients, MCP tool handlers, MCP resources, MCP prompts, or MCP transports.
- Node.js services that export traces, metrics, or logs via OpenTelemetry.
- Aspire Dashboard or another OTLP collector receiving telemetry over gRPC.
- LogTape OTEL sink for structured logs.
- GenAI agent/provider spans and token usage metrics.

## Primary goals

Implement standards-aligned observability with:
1. OpenTelemetry Node SDK for traces and metrics.
2. LogTape OTEL sink for structured logs when logs are in scope.
3. OTLP gRPC export to Aspire locally or to a collector/vendor in other environments.
4. OpenTelemetry MCP and GenAI semantic conventions for span names and attributes.
5. Custom metrics that are low-cardinality and useful for service-level dashboards.

## Do not do this

- Do not invent nonstandard attribute names when an OpenTelemetry semantic convention exists.
- Do not put high-cardinality identifiers on metrics:
  - `mcp.session.id`
  - `jsonrpc.request.id`
  - `user.id`
  - `request.id`
  - `trace.id`
  - raw URLs
  - resource URIs
  - unbounded error messages
- Do not put secrets, tokens, prompts with sensitive content, API keys, auth headers, or PII in spans, logs, or metrics.
- Do not use `localhost` between Docker containers. Use the Compose service name.
- Do not use LogTape as the traces/metrics SDK. Use OpenTelemetry Node SDK for traces and metrics; use LogTape for logs.
- Do not include `mcp.resource.uri` in span names by default. Put it in attributes only when safe.

## Required architecture

For each service:

```text
Node.js service or MCP process
  -> OpenTelemetry Node SDK
  -> OTLP gRPC exporter
  -> Aspire Dashboard or OTEL Collector
```

For logs, add:

```text
LogTape structured logs
  -> @logtape/otel sink
  -> OTLP endpoint
```

Use unique service names per process:
- `apps-api`
- `apps-worker`
- `apps-mcp`
- `mcp-client`
- `mcp-server`

## Local endpoint rules

### Node processes running directly in WSL/Linux host

Use:

```bash
OTEL_EXPORTER_OTLP_PROTOCOL=grpc
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4317
OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=http://localhost:4317
OTEL_EXPORTER_OTLP_METRICS_ENDPOINT=http://localhost:4317
```

Aspire Docker mapping:

```bash
docker run --rm \
  -p 18888:18888 \
  -p 4317:18889 \
  -p 4318:18890 \
  --name aspire-dashboard \
  mcr.microsoft.com/dotnet/aspire-dashboard:latest
```

### Node services running inside Docker Compose

Do not use `localhost`. Use the Aspire container service name and internal OTLP gRPC port:

```yaml
environment:
  OTEL_EXPORTER_OTLP_PROTOCOL: grpc
  OTEL_EXPORTER_OTLP_ENDPOINT: http://aspire-dashboard:18889
  OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: http://aspire-dashboard:18889
  OTEL_EXPORTER_OTLP_METRICS_ENDPOINT: http://aspire-dashboard:18889
```

## Package baseline

Add the OpenTelemetry Node packages when missing:

```bash
pnpm add \
  @opentelemetry/api \
  @opentelemetry/sdk-node \
  @opentelemetry/auto-instrumentations-node \
  @opentelemetry/exporter-trace-otlp-grpc \
  @opentelemetry/exporter-metrics-otlp-grpc \
  @opentelemetry/sdk-metrics \
  @opentelemetry/resources \
  @opentelemetry/semantic-conventions
```

For LogTape logs:

```bash
pnpm add @logtape/logtape @logtape/otel
```

## Telemetry bootstrap

Create or update a telemetry bootstrap that runs before all other app imports.

```ts
// telemetry.ts
import { NodeSDK } from "@opentelemetry/sdk-node";
import { getNodeAutoInstrumentations } from "@opentelemetry/auto-instrumentations-node";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-grpc";
import { OTLPMetricExporter } from "@opentelemetry/exporter-metrics-otlp-grpc";
import { PeriodicExportingMetricReader } from "@opentelemetry/sdk-metrics";
import { resourceFromAttributes } from "@opentelemetry/resources";
import {
  ATTR_SERVICE_NAME,
  ATTR_SERVICE_VERSION,
} from "@opentelemetry/semantic-conventions";

export function startTelemetry(options: {
  serviceName: string;
  serviceVersion: string;
}) {
  const sdk = new NodeSDK({
    resource: resourceFromAttributes({
      [ATTR_SERVICE_NAME]: options.serviceName,
      [ATTR_SERVICE_VERSION]: options.serviceVersion,
    }),

    traceExporter: new OTLPTraceExporter({
      url:
        process.env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT ??
        process.env.OTEL_EXPORTER_OTLP_ENDPOINT,
    }),

    metricReader: new PeriodicExportingMetricReader({
      exporter: new OTLPMetricExporter({
        url:
          process.env.OTEL_EXPORTER_OTLP_METRICS_ENDPOINT ??
          process.env.OTEL_EXPORTER_OTLP_ENDPOINT,
      }),
      exportIntervalMillis: Number(
        process.env.OTEL_METRIC_EXPORT_INTERVAL_MS ?? 5000,
      ),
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
```

Entrypoint pattern:

```ts
// index.ts
import { startTelemetry } from "./telemetry.js";

startTelemetry({
  serviceName: "apps-mcp",
  serviceVersion: process.env.npm_package_version ?? "0.0.0",
});

// Import/start app after telemetry bootstrap.
```

## MCP semantic convention rules

Use OpenTelemetry MCP semantic conventions for MCP client/server spans.

### Standard MCP attributes

Use these exact names when applicable:

```ts
{
  "mcp.method.name": "tools/call",
  "mcp.protocol.version": "2025-06-18",
  "mcp.resource.uri": "file:///safe/resource",
  "mcp.session.id": sessionId,

  "gen_ai.tool.name": toolName,
  "gen_ai.prompt.name": promptName,
  "jsonrpc.request.id": requestId,
  "rpc.response.status_code": statusCode,

  "network.transport": "pipe", // stdio
  "network.protocol.name": "mcp"
}
```

Transport mapping:
- stdio: `network.transport = "pipe"`, `app.transport = "stdio"`
- SSE/HTTP: `network.transport = "tcp"`, `network.protocol.name = "http"`, `app.transport = "sse"` or `"http"`

`app.transport` is application-owned, not an OpenTelemetry semantic convention.

### Span naming

Use:

```text
{mcp.method.name} {target}
```

Examples:
- `tools/call find_issues`
- `prompts/get analyze-code`
- `resources/read`
- `mcp.connect/stdio`
- `mcp.auth/oauth`

For resources, prefer `resources/read` unless an explicit low-cardinality target is safe.

## GenAI semantic convention rules

Use OpenTelemetry GenAI attributes when calling model providers.

For chat/completion spans:

```ts
{
  "gen_ai.operation.name": "chat",
  "gen_ai.provider.name": "anthropic",
  "gen_ai.request.model": "claude-3-5-sonnet-20241022",
  "gen_ai.request.max_tokens": 4096,
  "gen_ai.usage.input_tokens": 150,
  "gen_ai.usage.output_tokens": 2048
}
```

Span naming:

```text
chat claude-3-5-sonnet-20241022
```

For MCP tool execution spans, use:

```ts
{
  "mcp.method.name": "tools/call",
  "gen_ai.operation.name": "execute_tool",
  "gen_ai.tool.name": "find_issues"
}
```

Span naming:

```text
tools/call find_issues
```

## MCP tool tracing helper

Prefer a reusable wrapper around tool handlers.

```ts
import { SpanStatusCode, trace } from "@opentelemetry/api";

const tracer = trace.getTracer("mcp-observability");

export async function traceMcpTool<T>(args: {
  toolName: string;
  sessionId?: string;
  protocolVersion?: string;
  transport: "stdio" | "sse" | "http";
  requestId?: string | number;
  attributes?: Record<string, string | number | boolean>;
  execute: () => Promise<T>;
}): Promise<T> {
  const networkTransport = args.transport === "stdio" ? "pipe" : "tcp";

  return tracer.startActiveSpan(`tools/call ${args.toolName}`, async (span) => {
    span.setAttributes({
      "mcp.method.name": "tools/call",
      "gen_ai.operation.name": "execute_tool",
      "gen_ai.tool.name": args.toolName,
      "network.transport": networkTransport,
      "network.protocol.name": args.transport === "stdio" ? "mcp" : "http",
      "app.transport": args.transport,
      ...(args.sessionId ? { "mcp.session.id": args.sessionId } : {}),
      ...(args.protocolVersion
        ? { "mcp.protocol.version": args.protocolVersion }
        : {}),
      ...(args.requestId !== undefined
        ? { "jsonrpc.request.id": String(args.requestId) }
        : {}),
      ...(args.attributes ?? {}),
    });

    try {
      const result = await args.execute();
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
```

Usage:

```ts
export const findIssues = createTool("find_issues", async (context, params) => {
  return traceMcpTool({
    toolName: "find_issues",
    sessionId: context.sessionId,
    protocolVersion: context.protocolVersion,
    transport: context.transport,
    requestId: context.requestId,
    attributes: {
      "app.constraint.organization_slug": context.organizationSlug,
      "app.constraint.project_slug": context.projectSlug,
    },
    execute: () => actuallyFindIssues(context, params),
  });
});
```

## Custom metrics

Create metrics from a shared module. Keep metric dimensions low-cardinality.

```ts
import { metrics } from "@opentelemetry/api";

const meter = metrics.getMeter("mcp-observability");

export const mcpToolCalls = meter.createCounter("mcp.tool.calls", {
  description: "Number of MCP tool calls",
  unit: "{call}",
});

export const mcpToolErrors = meter.createCounter("mcp.tool.errors", {
  description: "Number of failed MCP tool calls",
  unit: "{error}",
});

export const mcpToolDuration = meter.createHistogram("mcp.tool.duration", {
  description: "MCP tool execution duration",
  unit: "ms",
});

export const genAiTokenUsage = meter.createCounter("gen_ai.client.token.usage", {
  description: "GenAI token usage observed by the client",
  unit: "{token}",
});
```

Metric attribute allowlist:

```ts
type McpMetricAttrs = {
  "gen_ai.tool.name"?: string;
  "gen_ai.provider.name"?: string;
  "gen_ai.request.model"?: string;
  "gen_ai.operation.name"?: string;
  "app.transport"?: "stdio" | "sse" | "http";
  "app.route.group"?: string;
  "http.request.method"?: string;
  "http.route"?: string;
  "http.response.status_code"?: number;
  "app.response.status_class"?: "1xx" | "2xx" | "3xx" | "4xx" | "5xx";
};
```

Do not add session/request/user identifiers to metrics.

Tool wrapper with metrics:

```ts
export async function observeMcpTool<T>(args: {
  toolName: string;
  sessionId?: string;
  transport: "stdio" | "sse" | "http";
  provider?: string;
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
  execute: () => Promise<T>;
}): Promise<T> {
  const metricAttrs = {
    "gen_ai.tool.name": args.toolName,
    "app.transport": args.transport,
    ...(args.provider ? { "gen_ai.provider.name": args.provider } : {}),
    ...(args.model ? { "gen_ai.request.model": args.model } : {}),
  };

  const start = performance.now();

  return traceMcpTool({
    toolName: args.toolName,
    sessionId: args.sessionId,
    transport: args.transport,
    attributes: {
      ...(args.provider ? { "gen_ai.provider.name": args.provider } : {}),
      ...(args.model ? { "gen_ai.request.model": args.model } : {}),
    },
    execute: async () => {
      try {
        const result = await args.execute();

        mcpToolCalls.add(1, metricAttrs);
        mcpToolDuration.record(performance.now() - start, metricAttrs);

        if (typeof args.inputTokens === "number") {
          genAiTokenUsage.add(args.inputTokens, {
            ...metricAttrs,
            "gen_ai.token.type": "input",
          });
        }

        if (typeof args.outputTokens === "number") {
          genAiTokenUsage.add(args.outputTokens, {
            ...metricAttrs,
            "gen_ai.token.type": "output",
          });
        }

        return result;
      } catch (error) {
        mcpToolErrors.add(1, metricAttrs);
        throw error;
      }
    },
  });
}
```

## HTTP response metric

For HTTP/SSE endpoints, use one low-cardinality counter:

```ts
const serverResponses = meter.createCounter("app.server.response", {
  description: "Count of tracked HTTP responses",
  unit: "{response}",
});

serverResponses.add(1, {
  "http.request.method": method,
  "http.route": routeTemplate,
  "http.response.status_code": statusCode,
  "app.response.status_class": `${Math.floor(statusCode / 100)}xx`,
  "app.route.group": routeGroup,
});
```

For local rate limits only:

```ts
serverResponses.add(1, {
  "http.request.method": method,
  "http.route": routeTemplate,
  "http.response.status_code": 429,
  "app.response.status_class": "4xx",
  "app.route.group": routeGroup,
  "app.response.reason": "local_rate_limit",
  "app.rate_limit.scope": "ip",
});
```

Provider/upstream 429s should not include `app.response.reason=local_rate_limit`.

## Error classification

Skip issue logging for:
- Expected user input errors.
- Validation errors.
- 4xx API responses except 429.

Always log and mark spans as errors for:
- 5xx errors.
- Network failures.
- Unexpected exceptions.
- 429 rate limit errors.

Span error handling:

```ts
span.recordException(error as Error);
span.setStatus({
  code: SpanStatusCode.ERROR,
  message: error instanceof Error ? error.message : String(error),
});
```

## LogTape logs

When logs are requested, configure LogTape separately. Keep logs correlated with trace context when supported.

```ts
import { configure, getLogger } from "@logtape/logtape";
import { getOpenTelemetrySink } from "@logtape/otel";

export async function setupLogging(serviceName: string) {
  await configure({
    sinks: {
      otel: getOpenTelemetrySink({
        serviceName,
        otlpExporterConfig: {
          url: process.env.OTEL_EXPORTER_OTLP_ENDPOINT ?? "http://localhost:4317",
        },
      }),
    },
    loggers: [
      {
        category: [],
        sinks: ["otel"],
        lowestLevel: "debug",
      },
    ],
  });

  return getLogger([serviceName]);
}
```

If using gRPC for LogTape, ensure:

```bash
OTEL_EXPORTER_OTLP_PROTOCOL=grpc
```

## Review checklist

When editing instrumentation, verify:

- [ ] Telemetry bootstrap runs before instrumented imports.
- [ ] Each process has a unique `service.name`.
- [ ] `service.version` is set from package/env/version metadata.
- [ ] WSL host uses `http://localhost:4317`.
- [ ] Docker Compose services use `http://aspire-dashboard:18889`.
- [ ] MCP span names follow `{mcp.method.name} {target}`.
- [ ] MCP spans use `mcp.method.name`, `mcp.session.id`, `mcp.protocol.version` when available.
- [ ] Tool spans include `gen_ai.operation.name=execute_tool` and `gen_ai.tool.name`.
- [ ] GenAI chat spans use `gen_ai.operation.name=chat`.
- [ ] Metrics avoid session/request/user identifiers.
- [ ] Resource URIs are not placed in span names.
- [ ] Secrets and sensitive prompts are not logged or attached to spans.
- [ ] Error spans call `recordException` and set error status.
- [ ] Short-lived processes flush on shutdown.

## Common WSL/Aspire fixes

If only one service appears:
1. Check that each service has a unique `service.name`.
2. Check whether the services run on the WSL host or inside Docker.
3. Host processes use `localhost:4317`; containers use `aspire-dashboard:18889`.
4. Ensure `OTEL_EXPORTER_OTLP_PROTOCOL=grpc`.
5. Ensure short-lived scripts do not exit before `sdk.shutdown()` flushes telemetry.
6. Check that the collector port mapping is `-p 4317:18889`.

## Expected outcome

After applying this skill, Aspire or the OTEL collector should show:
- One resource per Node/MCP service.
- MCP tool traces named like `tools/call find_issues`.
- GenAI spans named like `chat claude-3-5-sonnet-20241022`.
- Tool metrics grouped by tool/model/provider/transport.
- No session IDs or request IDs as metric labels.
- Logs, traces, and metrics sharing consistent service metadata.

## Trace correlation with Copilot Chat

read the references `./references/copilot-trace-correlation.md` for best practices on correlating MCP traces with Copilot Chat spans when both are instrumented with OpenTelemetry.
