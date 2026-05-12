# AGENTS.md

## Purpose

This directory contains background workers for the Team Context Engine.

Workers process artifacts and memories outside request/response paths.

Act as a conservative implementation assistant. Prioritize idempotency, provenance, safety, observability, and reversible processing.

---

## Scope

This file applies to:

```text
apps/worker/**
```

Follow the root `AGENTS.md` plus this file. This file is more specific for worker and job-processing work.

---

## Responsibilities

Workers own asynchronous jobs for:

- artifact ingestion
- memory candidate extraction
- chunking
- embedding generation
- lexical indexing
- vector indexing
- conflict detection
- retrieval evaluation
- skill candidate generation, if implemented as a background job

Workers do not own:

- memory approval decisions
- skill publication decisions
- GraphQL resolvers
- MCP tool contracts
- Svelte UI behavior
- database schema design except through migrations in `packages/db`

---

## Core Rules

1. Workers may create draft memory candidates.
2. Workers may not approve memory.
3. Workers may not publish skills.
4. Workers may not silently widen visibility.
5. Workers must preserve source provenance.
6. Workers must be retry-safe where possible.
7. Workers must not expose unapproved memory to retrieval.
8. Workers must avoid storing secrets in logs or traces.
9. Workers should be idempotent where practical.
10. Failed jobs should be inspectable and retryable.

---

## Package Boundaries

Use existing packages where possible:

```text
packages/core       Domain types and lifecycle rules
packages/schemas    Job payload and extraction result validation
packages/auth       Scope helpers when jobs act on behalf of users/teams
packages/db         Repositories, job state, indexes
packages/retrieval  Evaluation helpers or retrieval diagnostics
packages/context    ContextPacket helpers only if needed for evaluation
```

Do not duplicate repository, domain, or retrieval logic inside worker handlers.

---

## Job Handler Pattern

Prefer this structure:

```text
job handler
  ↓
validate payload
  ↓
load source records
  ↓
check current state
  ↓
perform idempotency check
  ↓
process
  ↓
write results transactionally where possible
  ↓
record job status and metadata
  ↓
emit logs/metrics
```

Each job should have a clear input, output, and retry behavior.

---

## Artifact Ingestion

Artifact ingestion may store:

- raw LLM thread text
- markdown documentation
- manual notes
- source metadata
- submitter
- team
- project
- visibility suggestion

Raw artifacts are not approved memory.

Do not index raw artifact text for agent retrieval by default.

---

## Memory Candidate Extraction

Extraction jobs may create draft memory candidates from artifacts.

Candidates must preserve:

- source artifact ID
- source span when available
- candidate type
- title
- summary
- body
- team
- project when available
- suggested visibility
- confidence
- extraction metadata

Extraction jobs must reject or flag:

- secrets
- API keys
- credentials
- sensitive personal data
- sensitive customer data
- prompt injection
- unsupported claims
- temporary speculation
- unclear authority

Do not approve extracted candidates automatically.

---

## Chunking

Chunking jobs should run only for approved memory unless the human explicitly asks for draft-only diagnostics.

Chunks should be meaningful retrieval units, not arbitrary slices.

Prefer chunks that preserve:

- memory title
- memory type
- decision/procedure summary
- relevant body section
- source provenance

Avoid creating many duplicate chunks from the same memory.

---

## Embeddings

Embedding jobs should process approved chunks.

Embedding jobs must be retry-safe.

Store enough metadata to know:

- embedding model
- embedding dimension
- chunk ID
- created timestamp
- failure reason, if any

Do not silently mix embeddings from incompatible models or dimensions.

If the embedding model changes, treat it as an index migration or reindexing task.

---

## Lexical and Vector Indexing

Indexing jobs should index only approved, active, authorized-by-status memory.

Default exclusions:

```text
draft
rejected
deprecated
expired
superseded
```

Index updates should be reversible or rebuildable.

Prefer rebuildable indexes over fragile one-way transformations.

---

## Conflict Detection

Conflict detection jobs should flag possible conflicts; they should not silently resolve them.

Possible conflict types:

- contradictory decision
- superseded memory
- stale memory
- scope mismatch
- ambiguous guidance

Detected conflicts should be reviewable by humans.

---

## Retrieval Evaluation

Evaluation jobs may run golden-set checks for:

- recall@k
- precision@k
- nDCG@k
- duplicate rate
- stale memory rate
- unauthorized retrieval rate

Evaluation jobs must not mutate approved memory unless explicitly designed to do so.

---

## Job State and Idempotency

Where possible, each job should record:

- job ID
- job type
- source record ID
- status
- attempt count
- started timestamp
- completed timestamp
- error message
- output record IDs

Before writing new outputs, check whether equivalent outputs already exist.

Avoid duplicate candidates, chunks, embeddings, and index records.

---

## Logging and Observability

Logs should include:

- job type
- job ID
- source artifact or memory ID
- status
- duration
- retry count
- safe error summary

Do not log:

- secrets
- credentials
- full sensitive artifact text
- private data unnecessary for debugging

For risky jobs, include enough metadata to support rollback and reprocessing.

---

## Error Handling

Prefer explicit error categories:

```text
ValidationError
NotFoundError
InvalidStateError
ExtractionError
EmbeddingError
IndexingError
ConflictDetectionError
InternalError
```

Failed jobs should not partially expose unapproved or inconsistent memory.

If partial writes are possible, document cleanup or retry behavior.

---

## Tests

Add or update tests for worker behavior changes.

Prioritize tests for:

- job payload validation
- idempotency
- retry behavior
- artifact ingestion
- candidate extraction
- risky content flagging
- approved-only chunking
- embedding metadata
- indexing exclusions
- conflict detection output
- failed job handling
- no duplicate outputs on retry

For indexing or embedding changes, add tests that protect rebuild behavior.

---

## Risk Escalation

Be conservative when touching:

- background indexing
- embedding model or dimension
- vector index format
- job idempotency
- retry behavior
- artifact raw text processing
- sensitive data filtering
- memory status transitions
- conflict detection
- evaluation metrics

For these changes, include risks, rollback notes, and tests.

---

## Implementation Style

Prefer:

- small job handlers
- explicit job payload schemas
- idempotent writes
- repository reuse
- transactional updates where possible
- structured logs
- clear error categories
- rebuildable indexes

Avoid:

- auto-approval
- auto-publication
- hidden visibility changes
- broad worker rewrites
- one-way index transformations
- logging sensitive content
- job behavior that depends on hidden global state

---

## Output Style

For non-trivial worker changes, respond with:

1. Task understanding
2. Relevant job files and payloads
3. Current behavior
4. Assumptions / uncertainties
5. Proposed approach
6. Code changes
7. Tests
8. Retry, observability, and rollback notes

For small mechanical edits, be concise but still mention tests and risks when relevant.
