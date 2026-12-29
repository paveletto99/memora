# MEMORA Live Demo Guide

This page describes the commands and steps needed to run a live demo of MEMORA from a clean checkout.

The demo can be run in two modes:

- **Quick UI demo**: starts the SvelteKit review console with bundled sample data.
- **Full live demo**: runs SQLite migrations, GraphQL API, worker jobs, SvelteKit web UI, and MCP HTTP retrieval against the same local database.

## Prerequisites

- Node.js compatible with the repository toolchain.
- `pnpm` 11.x. The repository declares `pnpm@11.0.9`.
- `curl` for API checks.
- `jq` for copying IDs from JSON responses. If `jq` is not available, inspect each response and copy the IDs manually.
- Docker, if you want to show Copilot/OpenTelemetry traces in Aspire Dashboard.

From the repository root:

```bash
pnpm install
```

## Demo Scope

The full demo shows the main Team Context Engine lifecycle:

1. Store raw source text as a `MemoryArtifact`.
2. Extract a draft memory candidate with the worker.
3. Review and approve the draft through GraphQL or the web UI.
4. Queue extraction and indexing jobs from GraphQL or the web UI.
5. Retrieve approved memory through GraphQL search and MCP.
6. Inspect worker jobs, audit events, and retrieval traces in the web UI.

## Common Environment

Use one local SQLite file for all services:

```bash
export MEMORA_DATABASE_PATH="$PWD/.memora/memora.sqlite"
export MEMORA_DB_DATABASE_PATH="$MEMORA_DATABASE_PATH"

export MEMORA_USER_ID=demo-user
export MEMORA_TEAM_ID=team-context-engine
export MEMORA_PROJECT_IDS=memora

export MEMORA_API_USER_ID="$MEMORA_USER_ID"
export MEMORA_API_TEAM_ID="$MEMORA_TEAM_ID"
export MEMORA_API_PROJECT_IDS="$MEMORA_PROJECT_IDS"
export MEMORA_API_DATABASE_PATH="$MEMORA_DATABASE_PATH"
export MEMORA_API_HOST=127.0.0.1
export MEMORA_API_PORT=4000

export MEMORA_WORKER_DATABASE_PATH="$MEMORA_DATABASE_PATH"
export MEMORA_WORKER_ARTIFACT_ROOT=.

export MEMORA_MCP_USER_ID=demo-agent
export MEMORA_MCP_TEAM_ID="$MEMORA_TEAM_ID"
export MEMORA_MCP_PROJECT_IDS="$MEMORA_PROJECT_IDS"
export MEMORA_MCP_DATABASE_PATH="$MEMORA_DATABASE_PATH"
export MEMORA_MCP_TRANSPORT=http
export MEMORA_MCP_HOST=127.0.0.1
export MEMORA_MCP_PORT=5174

export MEMORA_WEB_GRAPHQL_ENDPOINT=http://127.0.0.1:4000/graphql
export MEMORA_WEB_PROJECT_ID=memora
export MEMORA_WEB_TEAM_ID=team-context-engine
```

Use an absolute `MEMORA_DATABASE_PATH` from the repository root so package scripts, worker jobs, API, MCP, and seed data all point at the same SQLite file even when `pnpm --filter` runs a script from a package directory.

## Optional Aspire Dashboard for Copilot Traces

Use this when you want the live demo to include local OpenTelemetry trace inspection for Copilot agent activity and MCP tool calls.

Start Aspire Dashboard before invoking Copilot or MCP tools:

```bash
docker run --rm -p 18888:18888 -p 4317:18889 -p 4318:18890 -d --name aspire-dashboard \
  -e ASPIRE_DASHBOARD_UNSECURED_ALLOW_ANONYMOUS=true \
  -e OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT=true \
  mcr.microsoft.com/dotnet/aspire-dashboard:latest
```

Open Aspire Dashboard:

```text
http://localhost:18888
```

Enable Copilot OpenTelemetry export in VS Code `settings.json`:

```json
{
  "github.copilot.chat.otel.enabled": true,
  "github.copilot.chat.otel.otlpEndpoint": "http://localhost:4318",
  "github.copilot.chat.otel.captureContent": false
}
```

Keep `captureContent` set to `false` for normal demos. Turn it on only in a trusted local environment, because captured prompts, tool arguments, tool results, and code can contain sensitive data.

For correlated traces, Copilot and any instrumented Memora MCP process must export to the same OTLP backend. Copilot appears with service name `copilot-chat`; instrumented Memora MCP spans should appear under their own service name and correlate with Copilot tool-call spans when MCP `params._meta.traceparent` is propagated.

Stop Aspire after the demo:

```bash
docker stop aspire-dashboard
```

## Quick UI Demo

Use this when you only need to show the human review console. It does not require the API or database.

```bash
pnpm --filter @memora/web dev
```

Open the local Vite URL that appears in the terminal, usually:

```text
http://localhost:5173
```

Without `MEMORA_WEB_GRAPHQL_ENDPOINT`, the web app falls back to bundled MVP sample data.

## Full Live Demo

Run these steps from the repository root.

### 1. Prepare the Database

```bash
mkdir -p .memora
pnpm --filter @memora/db migrate -- --database "$MEMORA_DATABASE_PATH"
pnpm --filter @memora/db validate
```

Expected result: migrations complete and validation passes. If migration fails before opening SQLite with an OpenTelemetry/logging error, run the same command again after disabling telemetry for the demo shell:

```bash
MEMORA_DB_TELEMETRY_ENABLED=false pnpm --filter @memora/db migrate -- --database "$MEMORA_DATABASE_PATH"
```

### 2. Seed Demo Memories

Optional but recommended for a richer live demo: seed 10 approved, source-attributed memories for the repository stack before starting services.

```bash
pnpm seed:demo -- --database "$MEMORA_DATABASE_PATH" --team team-context-engine --project memora
```

The seed script inserts approved memories and searchable chunks for TypeScript, Svelte 5, SvelteKit, GraphQL, SQLite FTS5, MCP, OpenTelemetry, Vitest, pnpm/Turbo, and oxlint/oxfmt. It is idempotent, so it can be rerun before a demo.

### 3. Start the GraphQL API

Open a new terminal, load the common environment, then run:

```bash
pnpm --filter @memora/api start
```

Check the health endpoint:

```bash
curl http://127.0.0.1:4000/health
```

Expected response:

```json
{"status":"ok"}
```

### 4. Start the Web UI

Open a second terminal, load the common environment, then run:

```bash
pnpm --filter @memora/web dev
```

Open the Vite URL, usually:

```text
http://localhost:5173
```

Because `MEMORA_WEB_GRAPHQL_ENDPOINT` is set, the web UI reads live data from the GraphQL API instead of bundled sample data.

During the full demo, keep the web UI open. The **Artifact Viewer** can queue extraction for a raw artifact, approved memory cards and **Search** rows can queue indexing, and **Worker Jobs** shows queued, running, succeeded, failed, and canceled jobs returned by GraphQL `jobRuns`.

### 5. Start the MCP HTTP Server

Open a third terminal, load the common environment, then run:

```bash
pnpm --filter @memora/mcp start:http
```

Check MCP health:

```bash
curl http://127.0.0.1:5174/health
```

Expected response:

```json
{"status":"ok","transport":"http"}
```

### 6. Create a Demo Artifact File

In the original terminal, create raw artifact text for the worker to read:

```bash
mkdir -p demo-artifacts
cat > demo-artifacts/retrieval-design-thread.md <<'EOF'
# Retrieval Design Thread

Decision: agents must retrieve team memory through MCP tools, not arbitrary GraphQL queries.

Procedure: default retrieval should use lexical search and dense search, combine results with weighted reciprocal rank fusion, rerank, deduplicate, detect conflicts, and return a ContextPacket.

Scope rule: retrieval must enforce user, team, project, visibility, freshness, and status filters. Approved memory is retrievable by default; draft, rejected, expired, and superseded memory is not.
EOF
```

### 7. Register the Artifact in GraphQL

```bash
ARTIFACT_RESPONSE=$(curl -s http://127.0.0.1:4000/graphql \
  -H 'content-type: application/json' \
  -d '{
    "query": "mutation CreateArtifact($input: CreateMemoryArtifactInput!) { createMemoryArtifact(input: $input) { id title rawTextPath teamId projectId } }",
    "variables": {
      "input": {
        "sourceType": "llm_thread",
        "title": "Retrieval design thread",
        "rawTextPath": "demo-artifacts/retrieval-design-thread.md",
        "contentHash": "demo-retrieval-design-thread-001",
        "teamId": "team-context-engine",
        "projectId": "memora",
        "suggestedVisibility": "team"
      }
    }
  }')

echo "$ARTIFACT_RESPONSE" | jq .
export ARTIFACT_ID=$(echo "$ARTIFACT_RESPONSE" | jq -r '.data.createMemoryArtifact.id')
echo "$ARTIFACT_ID"
```

Expected result: a new artifact ID is printed.

### 8. Queue Candidate Extraction

You can queue extraction from the web UI by opening **Artifact Viewer**, selecting the artifact, and clicking **Queue extraction**. The same operation can be run from GraphQL:

```bash
EXTRACTION_JOB_RESPONSE=$(curl -s http://127.0.0.1:4000/graphql \
  -H 'content-type: application/json' \
  -d "$(jq -n --arg artifactId "$ARTIFACT_ID" '{
    query: "mutation EnqueueExtraction($input: EnqueueMemoryCandidateExtractionJobInput!) { enqueueMemoryCandidateExtractionJob(input: $input) { id type status sourceArtifactId } }",
    variables: {
      input: {
        sourceArtifactId: $artifactId,
        teamId: "team-context-engine"
      }
    }
  }')")

echo "$EXTRACTION_JOB_RESPONSE" | jq .
export EXTRACTION_JOB_ID=$(echo "$EXTRACTION_JOB_RESPONSE" | jq -r '.data.enqueueMemoryCandidateExtractionJob.id')
echo "$EXTRACTION_JOB_ID"
```

Refresh **Worker Jobs** in the web UI to see the queued `memory_candidate_extraction` job.

### 9. Run the Worker for Extraction

Run one queued job by ID:

```bash
pnpm --filter @memora/worker start -- "$EXTRACTION_JOB_ID"
```

List draft memories:

```bash
DRAFT_RESPONSE=$(curl -s http://127.0.0.1:4000/graphql \
  -H 'content-type: application/json' \
  -d '{
    "query": "query Drafts($input: SearchMemoriesInput!) { searchMemories(input: $input) { id title status type summary visibility sourceArtifactId } }",
    "variables": {
      "input": {
        "teamId": "team-context-engine",
        "projectId": "memora",
        "status": "draft",
        "limit": 10
      }
    }
  }')

echo "$DRAFT_RESPONSE" | jq .
export MEMORY_ID=$(echo "$DRAFT_RESPONSE" | jq -r '.data.searchMemories[0].id')
echo "$MEMORY_ID"
```

At this point, the web UI review queue should show the draft candidate.

Refresh **Worker Jobs** again. The extraction job should move to `succeeded`, or show an error message if the worker could not read the artifact or create the candidate.

### 10. Approve the Memory

You can approve through the web UI, or run this GraphQL mutation:

```bash
APPROVE_RESPONSE=$(curl -s http://127.0.0.1:4000/graphql \
  -H 'content-type: application/json' \
  -d "$(jq -n --arg memoryId "$MEMORY_ID" '{
    query: "mutation Approve($id: ID!, $reviewNotes: String) { approveMemory(id: $id, reviewNotes: $reviewNotes) { id title status reviewedBy reviewNotes } }",
    variables: {
      id: $memoryId,
      reviewNotes: "Approved during live demo."
    }
  }')")

echo "$APPROVE_RESPONSE" | jq .
```

Expected result: the memory status is `approved`.

### 11. Queue Indexing Jobs

For the most reliable live demo, queue chunking only. SQLite FTS triggers update lexical retrieval when chunks are inserted, so this is enough for search and MCP retrieval.

You can queue indexing from the web UI in either place:

- **Artifact Viewer**: open the source artifact and click **Queue indexing** on a linked approved memory.
- **Search**: find an approved memory and click **Index** in the jobs column.

The same operation can be run from GraphQL:

```bash
INDEX_JOB_RESPONSE=$(curl -s http://127.0.0.1:4000/graphql \
  -H 'content-type: application/json' \
  -d "$(jq -n --arg memoryId "$MEMORY_ID" '{
    query: "mutation EnqueueIndexing($input: EnqueueMemoryIndexingJobsInput!) { enqueueMemoryIndexingJobs(input: $input) { id type status memoryId } }",
    variables: {
      input: {
        memoryId: $memoryId,
        teamId: "team-context-engine",
        includeVectorIndexing: false
      }
    }
  }')")

echo "$INDEX_JOB_RESPONSE" | jq .
export CHUNKING_JOB_ID=$(echo "$INDEX_JOB_RESPONSE" | jq -r '.data.enqueueMemoryIndexingJobs[0].id')
echo "$CHUNKING_JOB_ID"
```

Run the chunking job:

```bash
pnpm --filter @memora/worker start -- "$CHUNKING_JOB_ID"
```

Refresh **Worker Jobs** to confirm the indexing job moved from `queued` to `succeeded`.

### 12. Search Approved Memory Through GraphQL

```bash
curl -s http://127.0.0.1:4000/graphql \
  -H 'content-type: application/json' \
  -d '{
    "query": "query Search($input: SearchMemoriesInput!) { searchMemories(input: $input) { id title status type summary } }",
    "variables": {
      "input": {
        "query": "How should agents retrieve memory?",
        "teamId": "team-context-engine",
        "projectId": "memora",
        "status": "approved",
        "limit": 5
      }
    }
  }' | jq .
```

Expected result: the approved retrieval design memory appears in the results.

### 13. Retrieve Approved Memory Through MCP

MCP clients normally call tools through the MCP protocol. For a live demo, keep the MCP HTTP server running and connect your MCP-compatible client to:

```text
http://127.0.0.1:5174/mcp
```

Call the `retrieve_memory` tool with this input:

```json
{
  "query": "How should agents retrieve team memory safely?",
  "teamId": "team-context-engine",
  "projectIds": ["memora"],
  "memoryTypes": ["decision", "procedure", "project_fact"],
  "maxItems": 5,
  "freshness": {
    "includeDeprecated": false
  }
}
```

Expected result: a `ContextPacket` containing approved memories, excerpts, retrieval signals, omitted counts, conflicts, and prompt hints.

For Copilot in VS Code, make sure the Memora MCP server is registered before using the memory proposal prompt. If your VS Code MCP setup supports streamable HTTP servers, add a server entry equivalent to:

```json
{
  "servers": {
    "memora": {
      "type": "http",
      "url": "http://127.0.0.1:5174/mcp"
    }
  }
}
```

After the MCP server is connected, Copilot should expose Memora tools such as `memora/create_memory_candidate` and `memora/retrieve_memory`.

### 14. Create a Memory Proposal Through Copilot and MCP

Use [memory-proposal.prompt.md](.github/prompts/memory-proposal.prompt.md) in Copilot when you want the agent to save a draft memory proposal through the Memora MCP server. The prompt instructs Copilot to call the MCP `create_memory_candidate` tool, which creates a `draft` candidate only. It does not approve, index, or publish memory.

For the live demo, use the artifact ID from step 7 and ask Copilot to save a proposal such as:

```text
Use the Memora MCP to create a draft memory proposal from artifact ARTIFACT_ID.

Team: team-context-engine
Project: memora
Visibility: team
Type: decision

The reusable memory is: Agents must retrieve team memory through MCP tools, not arbitrary GraphQL queries. This keeps retrieval scoped, auditable, and aligned with the ContextPacket contract.
```

Expected result: Copilot calls `create_memory_candidate` and returns a draft memory ID. Refresh **Review** in the web UI to inspect the new proposal before approval.

If Aspire Dashboard is running and Copilot OpenTelemetry export is enabled, open `http://localhost:18888`, filter for service `copilot-chat`, and inspect the trace containing the MCP tool call. If the Memora MCP process is also instrumented and receives `params._meta.traceparent`, its server span should correlate with the Copilot tool-call span.

### 15. Inspect the Web UI

Refresh the web UI and walk through these views:

- **Review**: the draft disappears after approval.
- **Artifacts**: the source artifact remains visible as provenance.
- **Search**: approved memories are visible for the configured project.
- **Worker Jobs**: extraction and indexing jobs are visible with status, target, attempts, timestamps, and errors.
- **Audit**: artifact creation, candidate creation, approval, job creation, and retrieval trace events are visible when available.

## Useful Demo Commands

### List Artifacts

```bash
curl -s http://127.0.0.1:4000/graphql \
  -H 'content-type: application/json' \
  -d '{
    "query": "query Artifacts($input: ListMemoryArtifactsInput!) { memoryArtifacts(input: $input) { id title rawTextPath createdBy } }",
    "variables": {
      "input": {
        "teamId": "team-context-engine",
        "projectId": "memora",
        "limit": 20
      }
    }
  }' | jq .
```

### List Jobs

```bash
curl -s http://127.0.0.1:4000/graphql \
  -H 'content-type: application/json' \
  -d '{
    "query": "query Jobs($input: ListJobRunsInput!) { jobRuns(input: $input) { id type status attempts errorMessage memoryId sourceArtifactId } }",
    "variables": {
      "input": {
        "teamId": "team-context-engine",
        "projectId": "memora",
        "limit": 20
      }
    }
  }' | jq .
```

### List Retrieval Traces

```bash
curl -s http://127.0.0.1:4000/graphql \
  -H 'content-type: application/json' \
  -d '{
    "query": "query Traces($input: ListRetrievalTracesInput!) { retrievalTraces(input: $input) { id query finalMemoryIds lexicalResultIds denseResultIds createdAt } }",
    "variables": {
      "input": {
        "teamId": "team-context-engine",
        "projectId": "memora",
        "limit": 20
      }
    }
  }' | jq .
```

### Process the Next Queued Worker Job

```bash
MEMORA_WORKER_JOB_LIMIT=1 pnpm --filter @memora/worker start
```

### Process Several Queued Worker Jobs

```bash
MEMORA_WORKER_JOB_LIMIT=10 pnpm --filter @memora/worker start
```

## Service Commands Reference

Run these from the repository root.

| Command | Purpose |
| --- | --- |
| `pnpm install` | Install workspace dependencies. |
| `pnpm --filter @memora/db migrate -- --database "$MEMORA_DATABASE_PATH"` | Apply SQLite migrations to the demo database. |
| `pnpm --filter @memora/db migrate:dry-run -- --database "$MEMORA_DATABASE_PATH"` | Preview migrations without changing the demo database. |
| `pnpm --filter @memora/db validate` | Validate migrations against an in-memory database. |
| `pnpm seed:demo -- --database "$MEMORA_DATABASE_PATH" --team team-context-engine --project memora` | Seed 10 approved demo memories and chunks. |
| `pnpm --filter @memora/api start` | Type-check, build, and start the GraphQL API. |
| `pnpm --filter @memora/web dev` | Start the SvelteKit web UI in development mode. |
| `pnpm --filter @memora/worker start` | Type-check, build, and process queued worker jobs. |
| `pnpm --filter @memora/worker start -- <job-id>` | Process one worker job by ID. |
| `pnpm --filter @memora/mcp start` | Start the MCP server over stdio. |
| `pnpm --filter @memora/mcp start:http` | Start the MCP server over streamable HTTP. |
| `pnpm build` | Build packages and apps through Turbo. |
| `pnpm test` | Run workspace tests with `.env` and `.env.local` loaded. |
| `pnpm lint` | Build `packages/*`, then run oxlint with type-aware rules and TypeScript diagnostics. |
| `pnpm format` | Format the workspace with oxfmt. |

## Troubleshooting

### API Says `no such table`

The API is pointing at an unmigrated database. Stop the API, check `MEMORA_API_DATABASE_PATH`, and rerun:

```bash
pnpm --filter @memora/db migrate -- --database "$MEMORA_DATABASE_PATH"
```

### Web UI Shows Sample Data Instead of Live Data

Set the GraphQL endpoint before starting the web server:

```bash
export MEMORA_WEB_GRAPHQL_ENDPOINT=http://127.0.0.1:4000/graphql
pnpm --filter @memora/web dev
```

### GraphQL Returns an Unauthorized Error

Make sure the API caller scope matches the demo data:

```bash
export MEMORA_API_TEAM_ID=team-context-engine
export MEMORA_API_PROJECT_IDS=memora
```

### Worker Cannot Read the Artifact

The worker resolves relative `rawTextPath` values under `MEMORA_WORKER_ARTIFACT_ROOT`. For this demo, use:

```bash
export MEMORA_WORKER_ARTIFACT_ROOT=.
```

Then confirm the file exists:

```bash
test -f demo-artifacts/retrieval-design-thread.md && echo ok
```

### Search Does Not Return Approved Memory

Confirm the memory is approved and chunking has run:

```bash
curl -s http://127.0.0.1:4000/graphql \
  -H 'content-type: application/json' \
  -d '{
    "query": "query Search($input: SearchMemoriesInput!) { searchMemories(input: $input) { id title status } }",
    "variables": {
      "input": {
        "teamId": "team-context-engine",
        "projectId": "memora",
        "status": "approved",
        "limit": 20
      }
    }
  }' | jq .
```

If the memory is approved but retrieval is empty, rerun the chunking job or process queued jobs:

```bash
MEMORA_WORKER_JOB_LIMIT=10 pnpm --filter @memora/worker start
```

## Reset the Demo

Stop the API, web, worker, and MCP processes, then remove local demo state:

```bash
rm -rf .memora demo-artifacts
```

Then start again from **Prepare the Database**.
