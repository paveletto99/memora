# AGENTS.md

## Purpose

This directory contains the retrieval layer for the Team Context Engine.

The retrieval package is responsible for finding relevant approved team memory using hybrid retrieval:

```text
lexical retrieval + dense retrieval + fusion + reranking + deduplication
```

Act as a conservative implementation assistant. Prioritize correctness, ranking quality, authorization safety, testability, and explainable retrieval behavior.

---

## Scope

This file applies to:

```text
packages/retrieval/**
```

Follow the root `AGENTS.md` plus this file. This file is more specific for retrieval work.

---

## Responsibilities

The retrieval package owns:

- query analysis
- query intent classification
- lexical retrieval interfaces
- dense retrieval interfaces
- retrieval weighting
- weighted Reciprocal Rank Fusion
- reranking
- deduplication
- conflict detection helpers
- retrieval diagnostics
- retrieval evaluation helpers

The retrieval package does not own:

- database schema or migrations
- MCP tool handlers
- GraphQL resolvers
- Svelte UI behavior
- memory approval workflow
- raw artifact ingestion
- final ContextPacket transport formatting

---

## Core Retrieval Pipeline

Preserve this pipeline unless the human explicitly changes the architecture:

```text
query
  ↓
analyzeQuery
  ↓
lexicalSearch + denseSearch
  ↓
weightedRRF
  ↓
hydrate candidates
  ↓
rerank
  ↓
dedupe
  ↓
detect conflicts
  ↓
return ranked retrieval candidates
```

Do not skip lexical retrieval.

Do not skip dense retrieval.

Do not combine raw BM25 and vector scores directly.

---

## Package Boundaries

Use existing packages where appropriate:

```text
packages/core       Domain types and memory status/type definitions
packages/schemas    Shared validation schemas
packages/auth       Scope and authorization helpers
packages/db         Primitive lexical/vector query adapters, if implemented there
packages/context    ContextPacket construction after retrieval
```

Do not place SQL schema logic in this package.

Do not build final MCP or GraphQL responses here.

---

## Query Analysis

The query analyzer should extract:

- query intent
- exact terms
- entities
- code symbols
- issue IDs
- quoted terms
- project hints
- desired memory types
- exactness score
- semantic score

Supported query intents:

```text
exact_lookup
conceptual_lookup
debugging
decision_recall
procedure_lookup
skill_generation
conflict_check
```

Use exactness signals for:

- function names
- class names
- file paths
- ticket IDs
- database columns
- error messages
- quoted strings
- acronyms

Use semantic signals for:

- conceptual questions
- paraphrases
- broad design questions
- lessons learned
- skill generation requests

---

## Lexical Retrieval

Lexical retrieval is required for exact matching.

It should work well for:

- code symbols
- ticket IDs
- file paths
- database columns
- error messages
- exact project names
- acronyms
- quoted phrases

Do not remove lexical retrieval because dense retrieval appears to work in simple cases.

Lexical scores and vector scores use different scales. Do not add them together.

---

## Dense Retrieval

Dense retrieval is required for semantic matching.

It should work well for:

- conceptual questions
- paraphrases
- similar decisions
- related procedures
- lessons learned
- skill generation
- broad architecture questions

Dense retrieval may miss exact identifiers. Keep lexical retrieval as a parallel signal.

---

## Fusion

Use weighted Reciprocal Rank Fusion as the default fusion strategy.

Incorrect:

```ts
finalScore = bm25Score + cosineSimilarity;
```

Correct:

```text
rank lexical results
rank dense results
combine ranks with weighted RRF
```

Default formula:

```text
score(document) = sum(weight / (k + rank))
```

Default:

```text
k = 60
```

Suggested starting weights:

```ts
const retrievalWeights = {
  exact_lookup: { lexical: 1.6, dense: 0.8 },
  conceptual_lookup: { lexical: 0.9, dense: 1.4 },
  debugging: { lexical: 1.5, dense: 1.0 },
  decision_recall: { lexical: 1.1, dense: 1.2 },
  procedure_lookup: { lexical: 1.2, dense: 1.1 },
  skill_generation: { lexical: 0.8, dense: 1.4 },
  conflict_check: { lexical: 1.2, dense: 1.2 }
};
```

If changing weights, add or update tests.

---

## Reranking

Reranking should improve the fused candidate list using safe, explainable signals.

Useful reranking signals:

- RRF score
- exact entity match
- project match
- memory type match
- memory status
- memory confidence
- freshness
- source quality
- deprecation status
- supersession status

Default behavior should penalize:

- deprecated memory
- expired memory
- superseded memory
- low-confidence memory
- candidates outside requested project scope
- duplicate chunks from the same memory

Do not let reranking override authorization.

---

## Scope and Authorization

Retrieval must not return unauthorized memory.

Every retrieval must consider:

```text
userId
teamId
projectIds
visibility
status
expiresAt
supersedesMemoryId
```

Default retrieval should include only memories that are:

```text
approved
authorized for caller
within team/project scope
not expired
not superseded
not rejected
not deprecated unless explicitly requested
```

Prefer filtering before or during retrieval.

If filtering must happen after candidate retrieval, ensure unauthorized content is never returned to callers or agent-visible outputs.

---

## Deduplication

Avoid returning too many chunks from the same memory.

Default rules:

```text
max 2 chunks per memory
prefer approved decision/procedure summaries
remove duplicate or near-duplicate chunks
preserve highest-ranked chunk when duplicates conflict
```

Deduplication must preserve enough evidence for provenance.

---

## Conflict Detection

Conflict detection should flag possible contradictions, not silently choose one.

Check for:

- contradictory decisions
- superseded memory
- stale memory
- scope mismatch
- ambiguous guidance
- production-vs-MVP differences

A conflict is not always an error. Some apparent conflicts are scope differences.

Example:

```text
Use SQLite for the MVP.
Do not use SQLite for production scale.
```

This is likely a scope distinction, not a direct contradiction.

---

## Retrieval Output

This package should return ranked retrieval candidates, not final user-facing prose.

Each candidate should include:

- memory ID
- chunk ID
- title or summary when available
- relevant excerpt
- memory type
- status
- project/team scope
- provenance references
- lexical rank/score when available
- dense rank/score when available
- fusion score
- rerank score when available
- exclusion or omission reason when relevant

Final `ContextPacket` construction belongs in `packages/context`.

---

## Diagnostics

For retrieval debugging, expose enough information to answer:

- Did lexical retrieval find the exact terms?
- Did dense retrieval find semantic matches?
- Did fusion promote overlapping results?
- Did reranking penalize stale or mismatched candidates?
- Did scope filtering remove expected results?
- Did deduplication remove useful evidence?
- Did conflict detection identify contradictory guidance?

Do not hide retrieval signals that are needed for evaluation or debugging.

---

## Tests

Add or update tests for retrieval behavior changes.

Prioritize tests for:

- query intent classification
- exact identifier queries
- semantic/paraphrase queries
- mixed lexical + semantic queries
- weighted RRF ordering
- reranking signals
- deprecated/expired/superseded exclusion
- team/project scope filtering
- duplicate chunk removal
- conflict detection
- retrieval diagnostics output

Any change to fusion, weighting, reranking, or filtering should include tests.

---

## Risk Escalation

Be conservative when touching:

- authorization filters
- visibility rules
- retrieval ranking
- weighting defaults
- vector index assumptions
- lexical query construction
- stale/deprecated memory handling
- conflict detection
- evaluation metrics
- output candidate shape

For these changes, include risks, rollback notes, and tests.

---

## Implementation Style

Prefer:

- pure functions for scoring and fusion
- explicit types
- deterministic tests
- small ranking helpers
- dependency injection for retrievers
- clear separation between retrieval, filtering, and context packing

Avoid:

- hidden global weights
- raw score mixing
- broad ranking rewrites
- untested scoring changes
- authorization as an afterthought
- returning final agent prose from this package
- coupling retrieval logic to MCP or GraphQL transports

---

## Output Style

For non-trivial retrieval changes, respond with:

1. Task understanding
2. Relevant retrieval files and functions
3. Current behavior
4. Assumptions / uncertainties
5. Proposed approach
6. Code changes
7. Tests
8. Ranking, safety, and rollback notes

For retrieval debugging, respond with:

1. Query and expected intent
2. Lexical findings
3. Dense findings
4. Fusion/reranking findings
5. Scope/filter findings
6. Likely cause
7. Proposed fix
8. Tests to add
