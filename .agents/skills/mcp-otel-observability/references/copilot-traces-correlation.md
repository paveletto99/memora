To correlate your **TypeScript MCP worker** with **Copilot GenAI traces**, you need two things:

1. **Copilot and your worker must export to the same OTLP collector/backend.**
2. **Your worker must extract the MCP trace context from `params._meta.traceparent` and use it as the parent context for its server span.**

OpenTelemetry’s MCP convention explicitly recommends propagating W3C trace context inside the MCP request `params._meta` bag, including `traceparent`, `tracestate`, and optionally `baggage`. The MCP server span should then use that extracted context as its parent. ([OpenTelemetry][1])

## Target trace shape

You want traces like this:

```text
copilot-chat
└─ invoke_agent
   ├─ chat {model}
   ├─ tools/call my_tool              # Copilot/MCP client span
   │  └─ tools/call my_tool           # your TypeScript MCP worker SERVER span
   │     ├─ http GET downstream-api
   │     ├─ db query
   │     └─ worker business logic
   └─ chat {model}
```

This matches the OTel GenAI/MCP model: Copilot emits `invoke_agent`, `chat`, and `execute_tool`/MCP tool-call spans, while the MCP server span should become a child of the MCP client span when trace context is propagated. ([OpenTelemetry][2])

## 1. Run a local OTLP backend

For local debugging, the article uses Aspire Dashboard:

```bash
docker run --rm -p 18888:18888 -p 4317:18889 -p 4318:18890 -d --name aspire-dashboard \
  -e ASPIRE_DASHBOARD_UNSECURED_ALLOW_ANONYMOUS=true \
  -e OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT=true \
  mcr.microsoft.com/dotnet/aspire-dashboard:latest
```

Then open:

```text
http://localhost:18888
```

The article notes that Copilot can export traces, metrics, and events over OTLP, and Aspire can display the GenAI span tree and GenAI attributes. ([OpenTelemetry][2])

## 2. Enable Copilot OTel export

In VS Code `settings.json`:

```json
{
  "github.copilot.chat.otel.enabled": true,
  "github.copilot.chat.otel.otlpEndpoint": "http://localhost:4318",
  "github.copilot.chat.otel.captureContent": false
}
```

Use `captureContent: true` only in trusted local environments. Copilot does not capture prompts, tool arguments, or tool results by default; enabling content capture can include sensitive code, prompts, and tool data. ([Visual Studio Code][3])

Copilot’s default service name is `copilot-chat`, and it also emits a `session.id`, which is useful for filtering. ([Visual Studio Code][3])

## 3. Instrument your TypeScript worker

Install OTel packages:

```bash
npm install @opentelemetry/api \
  @opentelemetry/sdk-node \
  @opentelemetry/resources \
  @opentelemetry/auto-instrumentations-node \
  @opentelemetry/sdk-metrics \
  @opentelemetry/exporter-trace-otlp-http \
  @opentelemetry/exporter-metrics-otlp-http
```

OpenTelemetry’s Node SDK supports `NodeSDK`, auto-instrumentations, and OTLP exporters for traces and metrics. ([OpenTelemetry][4])

Create `instrumentation.ts`:

```ts
import { NodeSDK } from "@opentelemetry/sdk-node";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { getNodeAutoInstrumentations } from "@opentelemetry/auto-instrumentations-node";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { OTLPMetricExporter } from "@opentelemetry/exporter-metrics-otlp-http";
import { PeriodicExportingMetricReader } from "@opentelemetry/sdk-metrics";

const otlpBase =
  process.env.OTEL_EXPORTER_OTLP_ENDPOINT?.replace(/\/$/, "") ??
  "http://localhost:4318";

const sdk = new NodeSDK({
  resource: resourceFromAttributes({
    "service.name": process.env.OTEL_SERVICE_NAME ?? "my-mcp-worker",
    "service.version": process.env.npm_package_version ?? "0.0.0",
    "deployment.environment.name": process.env.NODE_ENV ?? "local"
  }),

  traceExporter: new OTLPTraceExporter({
    url: `${otlpBase}/v1/traces`
  }),

  metricReader: new PeriodicExportingMetricReader({
    exporter: new OTLPMetricExporter({
      url: `${otlpBase}/v1/metrics`
    })
  }),

  instrumentations: [
    getNodeAutoInstrumentations({
      // Optional: disable noisy fs spans for MCP servers.
      "@opentelemetry/instrumentation-fs": {
        enabled: false
      }
    })
  ]
});

sdk.start();
```

Run your worker with OTel initialized before app code:

```bash
OTEL_SERVICE_NAME=my-mcp-worker \
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318 \
node --import ./dist/instrumentation.js ./dist/server.js
```

For TypeScript during local dev:

```bash
OTEL_SERVICE_NAME=my-mcp-worker \
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318 \
npx tsx --import ./instrumentation.ts ./src/server.ts
```

Do **not** use `ConsoleSpanExporter` for an MCP server using `stdio`, because MCP JSON-RPC uses stdout. Write logs to stderr and export telemetry through OTLP.

## 4. Extract MCP trace context from `_meta`

This is the key part. MCP is JSON-RPC-based, and OTel’s MCP convention says HTTP trace context alone is not enough, especially for stdio and streaming transports. The trace context should be carried in `params._meta.traceparent` and extracted by the receiver. ([OpenTelemetry][1])

Create `mcp-tracing.ts`:

```ts
import {
  context,
  propagation,
  trace,
  SpanKind,
  SpanStatusCode,
  Span,
  metrics
} from "@opentelemetry/api";

const tracer = trace.getTracer("my-mcp-worker", "1.0.0");
const meter = metrics.getMeter("my-mcp-worker", "1.0.0");

const mcpServerDuration = meter.createHistogram("mcp.server.operation.duration", {
  unit: "s",
  description: "MCP request or notification duration observed by the server"
});

type JsonRpcRequest = {
  jsonrpc?: string;
  id?: string | number | null;
  method: string;
  params?: {
    name?: string;
    arguments?: unknown;
    _meta?: Record<string, unknown>;
    [key: string]: unknown;
  };
};

function extractMcpContext(req: JsonRpcRequest) {
  const meta = req.params?._meta ?? {};
  const carrier: Record<string, string> = {};

  for (const key of ["traceparent", "tracestate", "baggage"] as const) {
    const value = meta[key];
    if (typeof value === "string") {
      carrier[key] = value;
    }
  }

  return propagation.extract(context.active(), carrier);
}

function safeErrorType(err: unknown): string {
  if (err instanceof Error && err.name) return err.name;
  return "_OTHER";
}

export async function traceMcpServerRequest<T>(
  req: JsonRpcRequest,
  handler: (span: Span) => Promise<T>
): Promise<T> {
  const parentContext = extractMcpContext(req);

  const toolName =
    req.method === "tools/call" && typeof req.params?.name === "string"
      ? req.params.name
      : undefined;

  const spanName = toolName ? `${req.method} ${toolName}` : req.method;

  const attrs: Record<string, string | number | boolean> = {
    "mcp.method.name": req.method,
    "mcp.protocol.version": process.env.MCP_PROTOCOL_VERSION ?? "2025-06-18",
    "network.transport": process.env.MCP_TRANSPORT ?? "pipe"
  };

  if (req.id !== undefined && req.id !== null) {
    attrs["jsonrpc.request.id"] = String(req.id);
  }

  if (toolName) {
    attrs["gen_ai.operation.name"] = "execute_tool";
    attrs["gen_ai.tool.name"] = toolName;
  }

  const start = performance.now();

  return context.with(parentContext, async () => {
    return tracer.startActiveSpan(
      spanName,
      {
        kind: SpanKind.SERVER,
        attributes: attrs
      },
      async span => {
        try {
          const result = await handler(span);
          span.setStatus({ code: SpanStatusCode.OK });
          return result;
        } catch (err) {
          const errorType = safeErrorType(err);

          span.setAttribute("error.type", errorType);
          span.recordException(err as Error);
          span.setStatus({
            code: SpanStatusCode.ERROR,
            message: err instanceof Error ? err.message : String(err)
          });

          throw err;
        } finally {
          const durationSeconds = (performance.now() - start) / 1000;
          mcpServerDuration.record(durationSeconds, attrs);
          span.end();
        }
      }
    );
  });
}
```

Use this wrapper at the **raw MCP JSON-RPC boundary**:

```ts
async function handleJsonRpcRequest(req: JsonRpcRequest) {
  return traceMcpServerRequest(req, async span => {
    if (req.method === "tools/call") {
      const toolName = req.params?.name;

      return tracer.startActiveSpan(
        `execute ${toolName}`,
        async childSpan => {
          try {
            // Your actual tool implementation here.
            const result = await executeTool(toolName!, req.params?.arguments);

            return result;
          } finally {
            childSpan.end();
          }
        }
      );
    }

    return dispatchOtherMcpRequest(req);
  });
}
```

The important MCP attributes are:

```text
mcp.method.name           = "tools/call"
gen_ai.operation.name     = "execute_tool"
gen_ai.tool.name          = your tool name
jsonrpc.request.id        = JSON-RPC request id
mcp.session.id            = MCP session id, if available
mcp.protocol.version      = MCP protocol version
network.transport         = "pipe" for stdio, "tcp" for HTTP
network.protocol.name     = "http" for streamable HTTP
```

The OTel MCP spec says MCP tool-call spans are compatible with GenAI `execute_tool` spans, and recommends `gen_ai.operation.name = execute_tool` for tool calls. ([OpenTelemetry][1])

## 5. If you use the high-level MCP TypeScript SDK

If you are using:

```ts
server.registerTool("my_tool", config, async args => {
  // ...
});
```

you need access to the original JSON-RPC request metadata. The official TypeScript SDK exposes simple `registerTool` patterns for MCP servers, but the tracing hook should sit one layer lower if the callback does not expose `params._meta`. ([GitHub][5])

Use one of these approaches:

| Approach                           | When to use                                                                                                                                                                                                             |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Transport / middleware wrapper** | Best for Streamable HTTP or custom server adapters. Extract `_meta` before dispatching.                                                                                                                                 |
| **Low-level JSON-RPC handler**     | Best when you control the dispatcher. Wrap every MCP request.                                                                                                                                                           |
| **MCP instrumentation package**    | Best if you want automatic propagation. For example, OpenInference has a TypeScript MCP instrumentation package that handles context propagation but still requires traces from both client and server. ([Arize AI][6]) |
| **Manual span inside each tool**   | Acceptable fallback, but only works as a child trace if you can still extract `_meta.traceparent`.                                                                                                                      |

## 6. Configure the MCP worker in VS Code / Copilot

For a stdio MCP server, your MCP config should pass the same OTLP endpoint:

```json
{
  "servers": {
    "my-worker": {
      "command": "node",
      "args": [
        "--import",
        "/absolute/path/to/dist/instrumentation.js",
        "/absolute/path/to/dist/server.js"
      ],
      "env": {
        "OTEL_SERVICE_NAME": "my-mcp-worker",
        "OTEL_EXPORTER_OTLP_ENDPOINT": "http://localhost:4318",
        "MCP_TRANSPORT": "pipe"
      }
    }
  }
}
```

For a Streamable HTTP MCP server:

```bash
OTEL_SERVICE_NAME=my-mcp-worker \
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318 \
MCP_TRANSPORT=tcp \
MCP_PROTOCOL=http \
node --import ./dist/instrumentation.js ./dist/server.js
```

For HTTP transports, keep HTTP auto-instrumentation enabled too. The MCP spec notes that HTTP spans can provide useful transport-level details, but MCP spans should represent the actual MCP request/message and may link to transport spans. ([OpenTelemetry][1])

## 7. Verify correlation

In Aspire, Jaeger, Tempo, Honeycomb, Datadog, or another OTLP backend:

1. Filter service by `copilot-chat`.
2. Open a trace with an `invoke_agent` span.
3. Find `tools/call <your-tool>`.
4. Confirm there is a child span from `service.name = my-mcp-worker`.
5. Check the trace IDs match between Copilot and your worker.

If your worker spans appear as **separate root traces**, then one of these is happening:

| Symptom                                          | Likely cause                                     | Fix                                                                                                   |
| ------------------------------------------------ | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| Worker trace has a different trace ID            | No `params._meta.traceparent` reached the worker | Inspect raw MCP request; ensure Copilot/client propagates `_meta.traceparent`.                        |
| Worker sees `traceparent`, but still root span   | Extraction is not used as parent context         | Use `propagation.extract(...)` and start the `SERVER` span inside `context.with(parentContext, ...)`. |
| HTTP spans correlate, but MCP tool span does not | You are only relying on HTTP headers             | Extract from MCP `params._meta`, not just HTTP headers.                                               |
| No worker telemetry                              | Worker not initialized before app code           | Use `node --import ./instrumentation.js ...`.                                                         |
| Stdio MCP breaks                                 | Logs or console exporter writing to stdout       | Use OTLP exporter; write logs to stderr only.                                                         |
| Arguments/results missing                        | Content capture disabled                         | Enable only in trusted local debugging, and redact sensitive fields.                                  |

## Practical note about Copilot

Copilot definitely emits GenAI telemetry when OTel is enabled, including `invoke_agent`, `chat`, and `execute_tool` style spans. ([OpenTelemetry][2])

Whether your worker appears **inside the same trace** depends on whether the Copilot MCP client currently sends `traceparent` in `params._meta`. If it does, the code above will produce a unified distributed trace. If it does not, you can still correlate by:

```text
service.name = copilot-chat
service.name = my-mcp-worker
gen_ai.tool.name
mcp.method.name
jsonrpc.request.id
mcp.session.id
timestamp
```

but you will not get a true parent-child distributed trace until trace context is propagated across the MCP request.

[1]: https://opentelemetry.io/docs/specs/semconv/gen-ai/mcp/ "Semantic conventions for Model Context Protocol (MCP) | OpenTelemetry"
[2]: https://opentelemetry.io/blog/2026/genai-observability/ "Inside the LLM Call: GenAI Observability with OpenTelemetry | OpenTelemetry"
[3]: https://code.visualstudio.com/docs/copilot/guides/monitoring-agents "Monitor agent usage with OpenTelemetry"
[4]: https://opentelemetry.io/docs/languages/js/getting-started/nodejs/ "Node.js | OpenTelemetry"
[5]: https://github.com/modelcontextprotocol/typescript-sdk "GitHub - modelcontextprotocol/typescript-sdk: The official TypeScript SDK for Model Context Protocol servers and clients · GitHub"
[6]: https://arize.com/docs/phoenix/integrations/typescript/mcp/mcp-tracing-typescript?utm_source=chatgpt.com "MCP Tracing (TypeScript) - Phoenix"
