# Memora GraphQL API

This package exposes Memora's UI and admin GraphQL API.

It is intended for human-facing workflows. Agent-facing memory access should go through the MCP server instead of this service.

## What It Exposes

### Queries

- `memory(id: ID!)`
- `searchMemories(input: SearchMemoriesInput!)`

### Mutations

- `createMemoryCandidate(input: CreateMemoryCandidateInput!)`
- `approveMemory(id: ID!)`
- `rejectMemory(id: ID!)`
- `deprecateMemory(id: ID!)`

### HTTP Endpoints

- `POST /graphql`
- `GET /health`

## Current Scope

The current implementation is intentionally small.

It provides:

- a thin GraphQL transport over memory repository operations
- caller-scope enforcement for team, project, and private visibility checks
- draft memory candidate creation with conservative validation
- approval, rejection, and deprecation transitions for memory review workflows
- an optional retrieval-backed search seam for `searchMemories`

It does not currently provide:

- artifact browsing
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

When you do not inject a caller programmatically, the service resolves caller identity and scope from environment variables.

### Database

- `MEMORA_API_DATABASE_PATH`: explicit SQLite database path
- `MEMORA_DATABASE_PATH`: fallback database path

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
  approveMemory(id: $id) {
    id
    status
    updatedAt
  }
}
```

```graphql
mutation RejectMemory($id: ID!) {
  rejectMemory(id: $id) {
    id
    status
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

## Behavior Notes

### Authorization

All queries and mutations are scoped by caller identity.

The current service enforces:

- team access
- project access when the caller has project restrictions
- private memory visibility, where only the creator may read private memories

`memory(id)` returns `null` when the memory does not exist or is not visible to the caller.

### Candidate Safety

`createMemoryCandidate` always creates a memory with status `draft`.

Candidate content is rejected if it appears to contain:

- secrets or credentials
- bearer tokens
- prompt-injection phrases

### Search Behavior

`searchMemories` currently supports two execution paths:

- if a `memorySearch` implementation from `@memora/retrieval` is injected programmatically, the API uses that result ordering
- otherwise it falls back to repository filtering plus simple substring matching over `title`, `summary`, and `body`

This keeps the GraphQL contract stable while retrieval is still being integrated behind the API layer.

### Status Transitions

The current mutations enforce these transitions:

- `approveMemory` moves `draft` to `approved`
- `rejectMemory` moves `draft` to `rejected`
- `deprecateMemory` moves `approved` to `deprecated`

Invalid transitions return GraphQL errors with structured error codes.

## Programmatic Usage

The package exports the server helpers from `src/index.ts`:

- `createMemoraGraphqlServer`
- `startMemoraGraphqlServer`
- `resolveCallerFromEnvironment`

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
