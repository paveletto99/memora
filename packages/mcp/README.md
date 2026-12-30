# Memora MCP

This package exposes Memora's agent-facing MCP server.

It provides:

- MCP tools for retrieving approved memory, reading individual memories and source artifact metadata, creating draft candidates, and working with stored skill drafts.
- MCP prompts that guide agents toward safe memory usage.
- MCP resources for reading structured memory and skill payloads.
- `stdio` and streamable HTTP transports.

## What It Exposes

### Tools

- `retrieve_memory`
- `get_memory`
- `get_memory_artifact`
- `create_memory_candidate`
- `get_skill_prompt`
- `suggest_skill_from_memories`
- `list_memory_conflicts`

### Prompts

- `use_team_memory`
- `distill_thread_to_memory`
- `generate_skill_from_memory`
- `review_memory_conflict`

### Resources

- `memory://memory/{memoryId}`
- `artifact://artifact/{artifactId}`
- `memory://team/{teamId}/project/{projectId}`
- `skill://skill/{skillId}`

## Prerequisites

- `pnpm`
- workspace dependencies installed
- a migrated Memora SQLite database

From the repository root:

```bash
pnpm install
export MEMORA_MCP_DATABASE_PATH="$PWD/.memora/memora.sqlite"
pnpm --filter @memora/db migrate -- --database "$MEMORA_MCP_DATABASE_PATH"
```

The server opens the database at `MEMORA_MCP_DATABASE_PATH` and does not start without it. Use an absolute path: `pnpm --filter` runs package scripts from the package directory, so a relative path resolves against `packages/mcp`.

## Environment

The server resolves caller scope from environment variables when you do not inject a caller programmatically. A variable set to an empty value counts as unset.

### Database

- `MEMORA_MCP_DATABASE_PATH`: path to the migrated SQLite database, required unless `createMcpServer()` receives a `databasePath`
- `MEMORA_MCP_ENABLE_VECTOR_SEARCH`: `true` adds dense search over the stored chunk vectors to `retrieve_memory`; otherwise retrieval finds no dense results

### Caller identity and scope

- `MEMORA_MCP_USER_ID`: caller user ID; without it every tool call fails
- `MEMORA_MCP_TEAM_ID`: caller team ID; without it every tool call and resource read fails with `ValidationError`
- `MEMORA_MCP_PROJECT_IDS`: comma-separated allowed project IDs

### Transport

- `MEMORA_MCP_TRANSPORT`: `http` selects HTTP; any other value, or none, selects `stdio`
- `MEMORA_MCP_HOST`: HTTP bind host, default `127.0.0.1`
- `MEMORA_MCP_PORT`: HTTP bind port, default `5173`

## Run The Server

### Stdio

Use this for MCP clients that launch the server as a subprocess.

From the repository root:

```bash
MEMORA_MCP_DATABASE_PATH="$PWD/.memora/memora.sqlite" \
MEMORA_MCP_USER_ID=agent-1 \
MEMORA_MCP_TEAM_ID=team-1 \
MEMORA_MCP_PROJECT_IDS=project-1,project-2 \
pnpm --filter @memora/mcp start
```

Equivalent direct transport selection:

```bash
pnpm --filter @memora/mcp start -- stdio
```

### HTTP

Use this when you want a long-running MCP endpoint.

```bash
MEMORA_MCP_DATABASE_PATH="$PWD/.memora/memora.sqlite" \
MEMORA_MCP_TRANSPORT=http \
MEMORA_MCP_USER_ID=agent-1 \
MEMORA_MCP_TEAM_ID=team-1 \
MEMORA_MCP_PORT=5173 \
pnpm --filter @memora/mcp start:http
```

You can also pass transport flags directly:

```bash
pnpm --filter @memora/mcp start:http -- --host=127.0.0.1 --port=5173
```

HTTP endpoints:

- `/mcp`: MCP transport endpoint for `POST`, `GET`, and `DELETE`; other methods get `405`
- `GET /health`: health check

Requests to `/mcp` whose `Host` or `Origin` header names a host other than `localhost`, `127.0.0.1`, `[::1]`, or the address the server listens on get `403`. This stops a web page from reaching the server through DNS rebinding. When the server listens on every interface (`0.0.0.0` or `::`), only the loopback names are accepted.

Example health check:

```bash
curl http://127.0.0.1:5173/health
```

Expected response:

```json
{"status":"ok","transport":"http"}
```

## Typical MCP Client Configuration

A client that launches the server over `stdio` reads JSON-RPC from the server's stdout. Point it at the built CLI, not at `pnpm --filter @memora/mcp start`: that script type-checks and builds first, and the build's progress output on stdout breaks the client's stream. Build from the repository root, again after pulling changes:

```bash
pnpm --filter @memora/mcp build
```

Example shape, with absolute paths:

```json
{
  "mcpServers": {
    "memora": {
      "command": "node",
      "args": ["/absolute/path/to/memora/packages/mcp/dist/cli.mjs", "--transport=stdio"],
      "env": {
        "MEMORA_MCP_DATABASE_PATH": "/absolute/path/to/memora.sqlite",
        "MEMORA_MCP_USER_ID": "agent-1",
        "MEMORA_MCP_TEAM_ID": "team-1",
        "MEMORA_MCP_PROJECT_IDS": "project-1,project-2"
      }
    }
  }
}
```

`--transport=stdio` keeps the client on `stdio` even when `MEMORA_MCP_TRANSPORT=http` is set in the environment.

## Observability

The CLI starts OpenTelemetry before loading the MCP server surface. Configure OTLP with standard `OTEL_EXPORTER_OTLP_*` variables and use `OTEL_SERVICE_NAME` or `MEMORA_MCP_SERVICE_NAME` to set the service name. The default service name is `apps-mcp`. Set `MEMORA_MCP_TELEMETRY_ENABLED=false` to run without OpenTelemetry.

Tool, prompt, and resource handlers extract W3C context from MCP request metadata (`_meta.traceparent`, `_meta.tracestate`, and `_meta.baggage`) so spans can correlate with Copilot GenAI traces when the client forwards that metadata.

Each tool call, prompt request, and resource read runs in a `tools/call <tool>`, `prompts/get <prompt>`, or `resources/read <resource>` span that parents the spans of the work it does. It records the `mcp.server.operation.*` metrics (tool calls also `mcp.tool.*`) and logs its start and end under `memora.mcp.observability`. Spans and metrics report the transport the CLI serves; an embedder passes `transport` to `makeMcpServer`, or `MEMORA_MCP_TRANSPORT`, then `MCP_TRANSPORT`, applies. The protocol version comes from `MCP_PROTOCOL_VERSION`, then `MEMORA_MCP_PROTOCOL_VERSION`, and defaults to `2025-06-18`.

## Tool Usage

The server returns structured JSON in MCP `structuredContent` and a text rendering of that same payload in `content`.

A failed tool call returns `isError: true`, `<code>: <message>` in `content`, and `{ "error": { "code", "message" } }` in `structuredContent`. The code is one of `ValidationError`, `UnauthorizedError`, `NotFoundError`, `InvalidStateError`, `ConflictError`, or `InternalError`. A failed resource read returns a JSON-RPC error with the same message.

A database or retrieval failure can name files, tables, or hosts, so clients get `InternalError` with `Unexpected server failure (reference <id>). See the server logs for details.` instead. The server logs every `InternalError` at error level under `memora.mcp.server` (JSON lines on stderr) with its full cause; for a hidden failure the record's `reference` matches the one the client got. Errors the client can fix are not logged.

### `retrieve_memory`

Use this to retrieve approved team memory as a `ContextPacket`.

Input:

```json
{
  "query": "How should agents access team memory safely?",
  "teamId": "team-1",
  "projectIds": ["project-1"],
  "memoryTypes": ["decision", "procedure"],
  "maxItems": 5,
  "freshness": {
    "includeDeprecated": false,
    "updatedAfter": "2026-05-01T00:00:00.000Z"
  }
}
```

Behavior:

- lexical search over approved memory chunks
- dense vector search when vector storage is configured
- team and project scope filtering
- visibility enforcement
- expiry and supersession exclusion
- persistent retrieval trace storage plus trace logging

Output shape:

- `query`
- `scope`
- `memories`
- `conflicts`
- `omitted`
- `promptHints`

### `get_memory`

Use this to read one memory plus its chunks.

Input:

```json
{
  "memoryId": "memory-123"
}
```

Output:

```json
{
  "memory": {
    "id": "memory-123",
    "type": "decision",
    "title": "Use MCP tools",
    "summary": "Use MCP tools for approved memory access.",
    "body": "Agents should use MCP tools for approved team memory.",
    "teamId": "team-1",
    "status": "approved",
    "visibility": "team",
    "createdBy": "agent-1",
    "createdAt": "2026-05-20T09:00:00.000Z",
    "updatedAt": "2026-05-20T09:00:00.000Z"
  },
  "chunks": []
}
```

### `create_memory_candidate`

Use this to create a draft memory candidate for later review.

Input:

```json
{
  "sourceArtifactId": "artifact-123",
  "teamId": "team-1",
  "projectId": "project-1",
  "proposedType": "procedure",
  "title": "How to run retrieval locally",
  "summary": "Draft procedure for local retrieval testing.",
  "body": "Run migrations before querying retrieval.",
  "visibility": "team"
}
```

Notes:

- the candidate is always created with status `draft`
- when artifact storage is configured, `sourceArtifactId` must reference a visible artifact in the same team and compatible project scope
- risky content is rejected if it looks like secrets, credentials, or prompt injection

### `get_memory_artifact`

Use this to read source artifact metadata. Raw artifact text is not returned by this MCP tool.

Input:

```json
{
  "artifactId": "artifact-123"
}
```

Output:

```json
{
  "artifact": {
    "id": "artifact-123",
    "sourceType": "llm_thread",
    "title": "Planning thread",
    "rawTextPath": "memora://artifacts/artifact-123/raw.txt",
    "teamId": "team-1",
    "projectId": "project-1",
    "suggestedVisibility": "team",
    "createdBy": "agent-1",
    "createdAt": "2026-05-20T09:00:00.000Z",
    "updatedAt": "2026-05-20T09:00:00.000Z"
  }
}
```

### `get_skill_prompt`

Use this to read an approved stored skill as a reusable prompt. The output includes the skill's source memory IDs and required MCP tools when present.

Input by ID:

```json
{
  "skillId": "skill-123",
  "taskContext": "Investigate retrieval misses."
}
```

Input by name:

```json
{
  "skillName": "Safe Prompt Pattern"
}
```

### `suggest_skill_from_memories`

Use this to create a draft stored skill from approved project memories.

Input:

```json
{
  "projectId": "project-1",
  "objective": "retrieve memory context"
}
```

Notes:

- requires caller team scope
- uses only approved memories visible to the caller
- creates a `draft` skill row, it does not publish anything
- returns `skillId`; `memoryId` may also appear as a deprecated compatibility alias

### `list_memory_conflicts`

Use this to inspect visible project-level conflicts. Persisted open conflicts are returned when conflict storage is configured, and supersession conflicts are derived from visible memories.

Input:

```json
{
  "projectId": "project-1"
}
```

## Resources

Resources return JSON payloads.

### Memory resource

- URI: `memory://memory/{memoryId}`
- payload: same shape as `get_memory`

### Artifact resource

- URI: `artifact://artifact/{artifactId}`
- payload: same shape as `get_memory_artifact`

### Project memories resource

- URI: `memory://team/{teamId}/project/{projectId}`
- payload: approved memories visible in that team/project scope

### Skill resource

- URI: `skill://skill/{skillId}`
- payload: approved stored skill JSON, including prompt template, required tools, source memory IDs, and review metadata

## Prompts

The server also exposes reusable prompts for MCP clients that support prompt discovery:

- `use_team_memory`
- `distill_thread_to_memory`
- `generate_skill_from_memory`
- `review_memory_conflict`

These prompts are guidance helpers. The actual memory access still happens through the tools and resources above.

## Development

Build:

```bash
pnpm --filter @memora/mcp build
```

Type-check:

```bash
pnpm --filter @memora/mcp tsgo
```

Tests:

```bash
pnpm --filter @memora/mcp test
```

If your environment uses a sandboxed Node runtime, SQLite-backed tests may fail because `better-sqlite3` is native. In that case, run the tests with the host Node runtime.

## Current Implementation Notes

- retrieval uses lexical search, plus dense vector search over the SQLite vector schema when `MEMORA_MCP_ENABLE_VECTOR_SEARCH=true`
- caller identity is environment-driven unless provided programmatically via `createMcpServer()`
- the server expects the memory tables to already exist; it does not run migrations on startup
- `get_skill_prompt` and `skill://skill/{skillId}` use approved rows from `skills`
- `suggest_skill_from_memories` creates draft rows in `skills` backed by approved source memory IDs
