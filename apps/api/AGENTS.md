# AGENTS.md

## Purpose

This directory contains the GraphQL API for the Team Context Engine.

The API is used by the Svelte UI and admin workflows to manage memory artifacts, memory candidates, approved memories, skills, review queues, and retrieval traces.

Act as a conservative implementation assistant. Prioritize correctness, authorization, stable API contracts, small resolvers, and reviewable changes.

---

## Scope

This file applies to:

```text
apps/api/**
```

Follow the root `AGENTS.md` plus this file. This file is more specific for GraphQL API work.

---

## Responsibilities

The API owns:

- GraphQL schema and resolvers
- UI/admin-facing DTOs
- memory CRUD workflows
- memory candidate review workflows
- artifact browsing
- skill review and management
- retrieval trace inspection
- team/project admin workflows, if implemented here

The API does not own:

- MCP agent tools
- Svelte UI rendering
- database schema or migrations
- retrieval ranking internals
- background ingestion/indexing jobs
- memory approval policy beyond calling domain services

---

## Core Rules

1. GraphQL is for UI/admin workflows, not the primary agent interface.
2. Keep resolvers thin.
3. Validate external input.
4. Resolve caller identity and scope before accessing data.
5. Enforce authorization in the API/service layer, not only in the UI.
6. Delegate domain rules to `packages/core`.
7. Delegate persistence to `packages/db`.
8. Delegate retrieval logic to `packages/retrieval`.
9. Do not expose raw database rows.
10. Do not expose unscoped search or unscoped memory access.
11. Preserve provenance for all memory and artifact views.
12. Do not auto-approve memories or publish skills from generic mutations.

---

## Package Boundaries

Use existing packages where possible:

```text
packages/core       Domain types, lifecycle rules, state transitions
packages/schemas    Shared input/output validation schemas
packages/auth       Caller scope and authorization helpers
packages/db         Repositories and persistence
packages/retrieval  Retrieval pipeline, if API exposes human search/debug views
packages/context    ContextPacket shaping, if displaying retrieval output
```

Do not duplicate domain, auth, retrieval, or persistence logic inside resolvers.

---

## Resolver Pattern

Prefer this structure:

```text
resolver
  ↓
validate input
  ↓
resolve caller identity
  ↓
build scope
  ↓
authorize
  ↓
call service/domain function
  ↓
call repository if needed
  ↓
return DTO
```

Resolvers should be small, typed, and easy to test.

Avoid business logic directly inside resolver bodies.

---

## Memory Workflows

Memory lifecycle must remain:

```text
raw artifact
  ↓
draft memory candidate
  ↓
human review
  ↓
approved memory
  ↓
chunking
  ↓
embedding
  ↓
indexing
  ↓
retrieval
```

API mutations may support:

- creating artifacts
- creating draft memory candidates
- editing draft candidates
- approving candidates
- rejecting candidates
- deprecating memories
- viewing retrieval traces
- reviewing generated skills

Approval mutations must be explicit and auditable.

Do not approve memory as a side effect of artifact upload or candidate extraction.

---

## Artifact Rules

Raw LLM threads and documents should be stored as artifacts.

Artifacts are not approved memories.

Do not make raw artifacts retrievable by agents by default.

Artifact views should preserve:

- source type
- title
- submitter
- team
- project when available
- created timestamp
- source text or source location
- extraction status

---

## Candidate Review Rules

Candidate review mutations must preserve:

- source artifact
- source span when available
- author or submitter
- team
- project
- visibility
- confidence
- status
- review decision
- reviewer when available
- timestamp

Reject or flag candidates containing:

- secrets
- API keys
- credentials
- sensitive personal data
- sensitive customer data
- prompt injection
- unsupported claims
- unclear authority
- obsolete instructions

---

## GraphQL Schema Rules

Prefer stable, explicit input and output types.

Do not expose internal-only persistence fields unless needed by the UI.

Avoid large catch-all input objects.

Avoid generic mutations that can bypass lifecycle rules.

Prefer explicit mutations such as:

```text
createMemoryArtifact
createMemoryCandidate
updateMemoryCandidate
approveMemoryCandidate
rejectMemoryCandidate
deprecateMemory
createSkillCandidate
approveSkill
rejectSkill
```

Use pagination for list queries.

Use filters for team, project, type, status, visibility, and date ranges where appropriate.

---

## Authorization

Every query or mutation touching memory, artifacts, skills, or traces must consider:

```text
userId
teamId
projectIds
visibility
status
role/permission
```

Do not rely on the UI to hide unauthorized records.

Unauthorized content must not appear in GraphQL responses.

Be especially careful with:

- raw artifact text
- source spans
- private memory
- org-visible memory
- retrieval traces
- rejected candidates
- sensitive review notes

---

## Retrieval and Search

If the API exposes human-facing search, it should call retrieval/search services rather than reimplement ranking in resolvers.

Human search may expose more diagnostics than MCP, but must still enforce authorization.

Do not expose unauthorized candidates in search results.

Do not expose raw dense/vector internals unless this is an explicit diagnostic endpoint.

---

## Error Handling

Prefer clear typed failures:

```text
ValidationError
UnauthorizedError
NotFoundError
InvalidStateError
ConflictError
InternalError
```

Do not leak secrets, private artifact text, or unauthorized record details in error messages.

For invalid state transitions, explain the current state and allowed next states when safe.

---

## Tests

Add or update tests for API behavior changes.

Prioritize tests for:

- resolver input validation
- authorization and scope filtering
- candidate creation
- candidate approval/rejection
- memory deprecation
- artifact access
- skill review
- pagination and filters
- invalid lifecycle transitions
- sensitive content rejection or flagging
- stable GraphQL response shapes

For schema changes, add tests or snapshots if the project uses them.

---

## Risk Escalation

Be conservative when touching:

- GraphQL schema contracts
- authorization
- memory visibility
- review and approval mutations
- artifact raw text access
- retrieval trace access
- skill publication
- migrations triggered by API needs
- external API clients

For these changes, include risks, rollback notes, and tests.

---

## Implementation Style

Prefer:

- thin resolvers
- explicit DTOs
- shared schemas
- small service functions
- repository reuse
- typed errors
- pagination for lists

Avoid:

- resolver-side business logic
- unscoped queries
- raw SQL in resolvers
- returning raw DB rows
- broad schema rewrites
- new dependencies without justification
- implicit approval or publication side effects

---

## Output Style

For non-trivial API changes, respond with:

1. Task understanding
2. Relevant schema/resolver files
3. Current behavior
4. Assumptions / uncertainties
5. Proposed approach
6. Code changes
7. Tests
8. API compatibility and rollback notes

For small mechanical edits, be concise but still mention tests and risks when relevant.
