# Memora GraphQL API

This package exposes Memora's UI and admin GraphQL API.

It is intended for human-facing workflows. Agent-facing memory access should go through the MCP server instead of this service.

## What It Exposes

### Queries

- `memory(id: ID!)`
- `memoryArtifact(id: ID!)`
- `memoryArtifacts(input: ListMemoryArtifactsInput!)`
- `jobRun(id: ID!)`
- `jobRuns(input: ListJobRunsInput!)`
- `searchMemories(input: SearchMemoriesInput!)`

### Mutations

- `createMemoryArtifact(input: CreateMemoryArtifactInput!)`
- `createMemoryCandidate(input: CreateMemoryCandidateInput!)`
- `approveMemory(id: ID!, reviewNotes: String)`
- `rejectMemory(id: ID!, reviewNotes: String)`
- `deprecateMemory(id: ID!)`
- `enqueueMemoryCandidateExtractionJob(input: EnqueueMemoryCandidateExtractionJobInput!)`
- `enqueueMemoryIndexingJobs(input: EnqueueMemoryIndexingJobsInput!)`

### HTTP Endpoints

- `POST /graphql`
- `GET /health`

## Current Scope

The current implementation is intentionally small.

It provides:

- a thin GraphQL transport over memory repository operations
- caller-scope enforcement for team, project, and private visibility checks
- artifact creation, detail, and scoped list queries for raw source provenance
- draft memory candidate creation with conservative validation
- approval, rejection, and deprecation transitions with reviewer metadata for memory review workflows
- scoped worker job enqueue, detail, and list workflows for admin orchestration
- an optional retrieval-backed search seam for `searchMemories`

It does not currently provide:

- skill review workflows
- retrieval trace inspection
- a browser-based GraphQL IDE

## Prerequisites

- `pnpm`
- workspace dependencies installed
- a migrated Memora SQLite database

From the repository root:

```bash
pnpm install
pnpm db:migrate
```

If no database path is provided, the DB layer default is used:

```text
.memora/memora.sqlite
```

That path is resolved relative to the current working directory.

## Environment

When you do not inject a caller programmatically, the service resolves caller identity and scope from environment variables. A variable set to an empty value counts as unset, so the fallback or default applies.

### Database

- `MEMORA_API_DATABASE_PATH`: explicit SQLite database path
- `MEMORA_DATABASE_PATH`: fallback database path
- SQLite startup requires `sqlite-vec`; `pnpm db:migrate` creates both lexical and vector retrieval tables

### HTTP Server

- `MEMORA_API_HOST`: bind host, default `127.0.0.1`
- `MEMORA_API_PORT`: bind port, default `4000`
- `PORT`: fallback bind port

### Caller Identity And Scope

- `MEMORA_API_USER_ID`: caller user ID
- `MEMORA_API_TEAM_ID`: caller team ID
- `MEMORA_API_PROJECT_IDS`: comma-separated allowed project IDs

Fallbacks also work:

- `MEMORA_USER_ID`
- `MEMORA_TEAM_ID`
- `MEMORA_PROJECT_IDS`

## Run The Service

The start command assumes the target SQLite database already exists and has been migrated.

From the repository root:

```bash
pnpm db:migrate

MEMORA_API_USER_ID=user-1 \
MEMORA_API_TEAM_ID=team-1 \
MEMORA_API_PROJECT_IDS=project-1,project-2 \
pnpm --filter @memora/api start
```

If you want to use a different database file, point the service at that migrated database with `MEMORA_API_DATABASE_PATH` or `MEMORA_DATABASE_PATH`.

If startup fails with `no such table: memories`, the selected SQLite file has not been migrated yet.

This script:

- type-checks the package
- builds it to `dist/`
- starts the HTTP server from the built output

Stop the service with Ctrl-C or SIGTERM: it stops accepting connections, waits for open requests to finish, and closes the database before the process exits.

The service writes JSON log lines to stderr. A request that fails with `InternalError` is logged at error level under `memora.api.graphql`, with the full cause and stack trace. Errors the client can fix, such as `ValidationError` or `UnauthorizedError`, are not logged.

Failures such as a database or retrieval error can name files, tables, or hosts, so clients do not see their message. They get `InternalError` with `Unexpected server failure (reference <id>). See the server logs for details.`, and the log record has the same `reference` property.

The `dev` script only runs the build watcher:

```bash
pnpm --filter @memora/api dev
```

If you use `dev`, start the built server separately.

## HTTP Endpoints

### Health Check

```bash
curl http://127.0.0.1:4000/health
```

Expected response:

```json
{"status":"ok"}
```

### GraphQL Endpoint

Only `POST` is supported for GraphQL requests.

Example request:

```bash
curl http://127.0.0.1:4000/graphql \
  -H 'content-type: application/json' \
  -d '{
    "query": "query SearchMemories($input: SearchMemoriesInput!) { searchMemories(input: $input) { id title status } }",
    "variables": {
      "input": {
        "query": "GraphQL",
        "teamId": "team-1"
      }
    }
  }'
```

## GraphQL Examples

### Create A Memory Artifact

```graphql
mutation CreateMemoryArtifact($input: CreateMemoryArtifactInput!) {
  createMemoryArtifact(input: $input) {
    id
    title
    sourceType
    rawTextPath
    suggestedVisibility
    createdBy
    createdAt
  }
}
```

Example variables:

```json
{
  "input": {
    "sourceType": "llm_thread",
    "title": "Retrieval design thread",
    "rawTextPath": "artifacts/team-1/project-1/artifact-123.md",
    "contentHash": "sha256:artifact-123",
    "teamId": "team-1",
    "projectId": "project-1",
    "suggestedVisibility": "team"
  }
}
```

`rawTextPath` names the artifact's text file relative to the worker's `MEMORA_WORKER_ARTIFACT_ROOT`. Absolute paths, drive letters, and `..` segments fail with `ValidationError`.

### List Memory Artifacts

```graphql
query MemoryArtifacts($input: ListMemoryArtifactsInput!) {
  memoryArtifacts(input: $input) {
    id
    title
    sourceType
    projectId
    suggestedVisibility
    createdAt
  }
}
```

Supported `ListMemoryArtifactsInput` fields:

- `teamId`
- `limit`
- `projectId`
- `sourceType`
- `suggestedVisibility`
- `createdBy`
- `createdAfter`

### Read One Memory Artifact

```graphql
query MemoryArtifact($id: ID!) {
  memoryArtifact(id: $id) {
    id
    title
    sourceType
    rawTextPath
    contentHash
  }
}
```

### Read One Memory

```graphql
query Memory($id: ID!) {
  memory(id: $id) {
    id
    title
    type
    summary
    body
    status
    visibility
    createdAt
    updatedAt
  }
}
```

### Search Memories

```graphql
query SearchMemories($input: SearchMemoriesInput!) {
  searchMemories(input: $input) {
    id
    title
    type
    summary
    status
    updatedAt
  }
}
```

Supported `SearchMemoriesInput` fields:

- `teamId`
- `query`
- `limit`
- `projectId`
- `status`
- `type`
- `updatedAfter`
- `visibility`

### List Worker Jobs

```graphql
query JobRuns($input: ListJobRunsInput!) {
  jobRuns(input: $input) {
    id
    type
    status
    sourceArtifactId
    memoryId
    queuedAt
    startedAt
    finishedAt
    attempts
    maxAttempts
    errorMessage
  }
}
```

Supported `ListJobRunsInput` fields:

- `teamId`
- `limit`
- `projectId`
- `sourceArtifactId`
- `memoryId`
- `type`
- `status`

### Read One Worker Job

```graphql
query JobRun($id: ID!) {
  jobRun(id: $id) {
    id
    type
    status
    sourceArtifactId
    memoryId
    queuedAt
    errorMessage
  }
}
```

### Create A Draft Candidate

```graphql
mutation CreateMemoryCandidate($input: CreateMemoryCandidateInput!) {
  createMemoryCandidate(input: $input) {
    id
    title
    type
    status
    sourceArtifactId
  }
}
```

Example variables:

```json
{
  "input": {
    "sourceArtifactId": "artifact-123",
    "teamId": "team-1",
    "projectId": "project-1",
    "visibility": "team",
    "proposedType": "procedure",
    "title": "How to run the API locally",
    "summary": "Draft procedure for local API startup.",
    "body": "Run migrations before starting the GraphQL API."
  }
}
```

### Approve, Reject, Or Deprecate A Memory

```graphql
mutation ApproveMemory($id: ID!) {
  approveMemory(id: $id, reviewNotes: "Verified provenance and scope.") {
    id
    status
    reviewedBy
    reviewedAt
    reviewNotes
    updatedAt
  }
}
```

```graphql
mutation RejectMemory($id: ID!) {
  rejectMemory(id: $id, reviewNotes: "Unsupported claim in source artifact.") {
    id
    status
    reviewedBy
    reviewedAt
    reviewNotes
    updatedAt
  }
}
```

```graphql
mutation DeprecateMemory($id: ID!) {
  deprecateMemory(id: $id) {
    id
    status
    updatedAt
  }
}
```

### Enqueue Memory Candidate Extraction

Use this after creating or selecting a memory artifact. The queued worker job creates draft memory candidates only; it does not approve memory.

```graphql
mutation EnqueueExtraction($input: EnqueueMemoryCandidateExtractionJobInput!) {
  enqueueMemoryCandidateExtractionJob(input: $input) {
    id
    type
    status
    sourceArtifactId
    queuedAt
  }
}
```

Example variables:

```json
{
  "input": {
    "teamId": "team-1",
    "sourceArtifactId": "artifact-123"
  }
}
```

### Enqueue Approved Memory Indexing

Use this after a candidate has been reviewed and approved. The mutation queues `memory_chunking` first, then `vector_indexing` when vector indexing is included.

```graphql
mutation EnqueueIndexing($input: EnqueueMemoryIndexingJobsInput!) {
  enqueueMemoryIndexingJobs(input: $input) {
    id
    type
    status
    memoryId
    queuedAt
  }
}
```

Example variables:

```json
{
  "input": {
    "teamId": "team-1",
    "memoryId": "memory-123",
    "includeVectorIndexing": true
  }
}
```

## Behavior Notes

### Authorization

All queries and mutations are scoped by caller identity.

The current service enforces:

- team access
- project access when the caller has project restrictions
- private memory visibility, where only the creator may read private memories

`memory(id)` returns `null` when the memory does not exist or is not visible to the caller.

`memoryArtifact(id)` follows the same scoping pattern. Private artifacts are only visible to the artifact creator.

Job-run queries and enqueue mutations apply the same team, project, and private source checks through the linked artifact or memory when one exists.

### Candidate Safety

`createMemoryCandidate` always creates a memory with status `draft`.

Candidate content is rejected if it appears to contain:

- secrets or credentials
- bearer tokens
- prompt-injection phrases

### Search Behavior

`searchMemories` currently supports two execution paths:

- if a `memorySearch` implementation from `@memora/retrieval` is injected programmatically, the API uses that result ordering
- otherwise the API constructs a default hybrid search service over indexed chunks using lexical retrieval plus persisted dense vector retrieval
- if indexed retrieval has no hits, or when searching draft/rejected review queues, it falls back to repository filtering plus simple substring matching over `title`, `summary`, and `body`

Dense vector search uses the required `memory_chunk_vectors` SQLite schema created by `pnpm db:migrate`.

### Retrieval Trace Inspection

`retrievalTrace(id)` and `retrievalTraces(input)` expose safe diagnostic metadata for debugging retrieval:

- lexical, dense, fused, and final result IDs
- omitted counts
- query intent, exactness/semantic scores, and lexical/dense weights when persisted by the retrieval caller
- safe final-memory details such as ID, title, type, status, visibility, project, summary, and update time

Trace inspection does not expose raw embeddings or raw artifact text.

### Status Transitions

The current mutations enforce these transitions:

- `approveMemory` moves `draft` to `approved`
- `rejectMemory` moves `draft` to `rejected`
- `deprecateMemory` moves `approved` to `deprecated`

`approveMemory` and `rejectMemory` record `reviewedBy`, `reviewedAt`, and optional `reviewNotes` for UI review history.

Invalid transitions return GraphQL errors with structured error codes.

### Worker Job Enqueue Behavior

The enqueue mutations create `queued` records in `job_runs` for background workers to process later.

- extraction jobs require a visible source artifact
- indexing jobs require a visible, `approved` memory
- repeated enqueue requests return an existing `queued` or `running` job for the same source and job type
- vector indexing jobs are returned after chunking jobs so admin runners can process them in order

## Programmatic Usage

The package exports the server helpers from `src/index.ts`:

- `createMemoraGraphqlServer`
- `startMemoraGraphqlServer`
- `resolveCallerFromEnvironment`
- `makeMemoraGraphqlServer` and `listenMemoraGraphqlServer`: the same server for Effect programs, as a scoped resource; closing the scope stops the HTTP server and closes the database the server opened

Example:

```ts
import { createMemoraGraphqlServer } from "@memora/api";

const server = await createMemoraGraphqlServer({
  getCaller(request) {
    return {
      userId: "user-1",
      teamId: "team-1",
      projectIds: ["project-1"],
    };
  },
});

await server.listen({ host: "127.0.0.1", port: 4000 });
```

You can also inject dependencies for tests or composition:

- `repositories`
- `retrieval`
- `now`
- `getCaller`

## Test

From the repository root:

```bash
pnpm --filter @memora/api test
```
