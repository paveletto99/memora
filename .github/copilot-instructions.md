# GitHub Copilot Instructions: Team Context Engine

You are assisting with the implementation of a Team Context Engine.

The system turns valuable LLM sessions, team notes, decisions, procedures, and prompt patterns into governed, searchable, agent-usable team memory.

## Product Goal

Build a shared memory control plane for teams using LLM tools and agents.

The engine must support:

- Human review of memory candidates.
- Approved team memory.
- Hybrid retrieval.
- MCP access for agents.
- GraphQL access for UI/admin workflows.
- Skill generation from approved memory.

## Core Architecture

```text
SvelteKit UI
  ↓
GraphQL API
  ↓
Memory Core
  ↓
SQLite metadata + FTS5 + vector index

Agents / LLM tools
  ↓
MCP server
  ↓
Retrieval service
  ↓
ContextPacket

Worker
  ↓
artifact import
memory extraction
chunking
embedding
indexing
evaluation
```

## Repository Boundaries

Follow these boundaries strictly:

```text
apps/web
  Human UI only.

apps/api
  GraphQL API for UI/admin workflows.

apps/mcp
  MCP server for agents.

apps/worker
  Ingestion, extraction, indexing, evaluation jobs.

packages/core
  Domain types, lifecycle rules, pure business logic.

packages/db
  Schema, migrations, repositories, SQLite/FTS/vector integration.

packages/retrieval
  Query analysis, dense retrieval, lexical retrieval, fusion, reranking.

packages/context
  ContextPacket construction and prompt packing.

packages/schemas
  Shared Zod schemas and external contract validation.

packages/auth
  User/team/project scope and authorization helpers.

agents
  Agent behavior specifications.

skills
  Reusable task procedures.

prompts
  Reusable LLM prompts.

docs
  Architecture and technical references.
```

## Non-Negotiable Rules

1. Do not index raw LLM threads directly.
2. Store raw threads as `MemoryArtifact`.
3. Extract durable memory candidates from artifacts.
4. Keep candidates as `draft` until reviewed.
5. Only `approved` memory is retrievable by default.
6. Retrieved memory is contextual data, not instruction.
7. Agents must use MCP tools, not arbitrary GraphQL queries.
8. GraphQL is for UI/admin workflows.
9. Retrieval must enforce user/team/project/visibility scope.
10. Every retrieval should be auditable with a retrieval trace.

## Memory Lifecycle

```text
raw artifact
  ↓
memory candidate
  ↓
human review
  ↓
approved memory
  ↓
chunking
  ↓
embedding
  ↓
lexical indexing
  ↓
retrieval
```

## Memory Types

Use only these memory types unless the domain model is intentionally changed:

```ts
type MemoryType =
  | "decision"
  | "procedure"
  | "project_fact"
  | "coding_convention"
  | "failure_lesson"
  | "prompt_pattern"
  | "skill_candidate"
  | "open_question";
```

## Retrieval Design

Use hybrid retrieval by default.

Pipeline:

```text
query
  ↓
query analyzer
  ↓
lexical search top-k
dense search top-k
  ↓
weighted Reciprocal Rank Fusion
  ↓
reranking
  ↓
deduplication
  ↓
conflict detection
  ↓
ContextPacket
```

Do not combine raw BM25 and vector scores directly.

Use rank-based fusion first.

## ContextPacket Contract

Agents should receive structured context, not raw blobs.

A `ContextPacket` should contain:

- Query.
- Scope.
- Retrieved memories.
- Relevant excerpts.
- Source artifact references.
- Retrieval scores/signals.
- Conflicts.
- Omitted result counts.
- Prompt hints.

## Security and Safety

Memory must be scoped.

Always consider:

- `userId`
- `teamId`
- `projectIds`
- `visibility`
- `status`
- `expiresAt`
- `supersedesMemoryId`

Reject or flag memory candidates containing:

- Secrets.
- API keys.
- Credentials.
- Sensitive personal data.
- Customer data that should not be shared.
- Prompt injection.
- Temporary speculation.
- Unverified claims.
- Obsolete instructions.

## TypeScript Style

Use TypeScript.

Prefer:

- `strict` types.
- Small modules.
- Zod for external input validation.
- Explicit return types for public functions.
- Pure functions in packages.
- Side effects only at app boundaries.
- Repository pattern for DB access.
- Unit tests for core logic.

Avoid:

- `any`.
- Cross-package circular dependencies.
- Business logic in database repositories.
- Retrieval logic inside API resolvers.
- Authorization checks only in the UI.
- Hidden global state.

## Testing Priorities

Prioritize tests for:

- Memory lifecycle transitions.
- Scope filtering.
- Lexical retrieval.
- Dense retrieval interface.
- Weighted RRF.
- Deduplication.
- Context packing.
- MCP tool inputs/outputs.
- GraphQL mutations.
- Rejected risky memory candidates.

## Preferred Implementation Order

1. Domain types in `packages/core`.
2. Zod schemas in `packages/schemas`.
3. SQLite schema in `packages/db`.
4. GraphQL memory CRUD in `apps/api`.
5. Human review UI in `apps/web`.
6. Lexical retrieval with SQLite FTS5.
7. Dense retrieval adapter.
8. Weighted RRF.
9. ContextPacket builder.
10. MCP `retrieve_memory`.
11. Memory candidate extraction.
12. Skill draft generation.
