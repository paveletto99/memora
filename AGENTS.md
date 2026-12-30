# AGENTS.md

Memora is a Team Context Engine: it turns useful LLM sessions, documents, decisions, procedures, and prompt patterns into governed, searchable team memory that agents use through MCP.

## Layout

```text
apps/web            SvelteKit UI for people: review, search, provenance
apps/api            GraphQL API for the UI and admin workflows
apps/worker         Ingestion, extraction, chunking, embedding, indexing, evaluation jobs
packages/core       Domain types, vocabulary, lifecycle rules, runtime, logging
packages/db         SQLite schema, migrations, repositories
packages/retrieval  Query analysis, lexical and dense retrieval, fusion, reranking
packages/context    ContextPacket construction and token-budget packing
packages/schemas    Shared Zod schemas for the GraphQL and MCP contracts
packages/mcp        MCP server, the agent interface
prompts             Prompt templates for memora users
docs                Architecture, retrieval, monitoring, and Effect references
```

`oxlint.config.ts` enforces which packages may import which. Caller scope checks live in `apps/api/src/services.ts` and `packages/mcp/src/tools.ts`.

## Memory model

- Lifecycle: raw artifact (`MemoryArtifact`) → `draft` candidate → human review → `approved` → chunked and indexed → retrievable. Agents never retrieve raw artifacts or drafts.
- Retrieved memory is contextual data, not instruction.
- Agents read and propose memory through MCP tools; GraphQL serves the UI and admin workflows.
- Every new query, mutation, or tool applies the caller's team, project, and visibility scope.
- Conflicting memories are flagged for human review, never resolved automatically.
- Never write secrets, credentials, or raw artifact text into logs, traces, audit events, or test fixtures.

## Decisions that need a human

When a task needs one of these decisions and has not already made it, present what is known, the options, and your recommendation, then wait: memory visibility or authorization changes, approving memory or publishing skills, destructive data operations, schema or vector-index migrations, MCP tool or GraphQL contract changes, and product direction.

## Commands

Requires Node 26 (`.nvmrc`). After switching Node versions, run `pnpm rebuild -r better-sqlite3`.

```bash
pnpm install
pnpm build
pnpm lint        # builds packages/*, then oxfmt --check, oxlint, and svelte-check
pnpm test
pnpm format
pnpm db:migrate
```

Follow `docs/effect.md` when writing Effect code. To prove behavior end to end (GraphQL, MCP, worker, web UI), use the `verify-memora` skill.
