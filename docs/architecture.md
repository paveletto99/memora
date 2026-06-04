# Architecture review: Team Memory Engine

## Overall feedback
This is a strong proposal with a clear product vision and a practical architecture. Your focus on team-shared memory and MCP interfaces is well-aligned with the core user value of turning LLM sessions into durable, retrievable context for agents.

The difference matters. Raw LLM threads are noisy, repetitive, private by accident, and often contain outdated reasoning. The engine should store raw shared threads only as **source artifacts**, then distill them into **approved, typed, versioned memory objects** that agents can retrieve safely.

Research supports this direction: long-context models still lose relevant information depending on position, so a memory/retrieval layer remains useful even with large context windows. ([ACL Anthology][1]) MemGPT also argues for hierarchical external memory rather than trying to keep everything in the prompt. Self-RAG and CRAG both point to a key design principle: retrieval should be adaptive and evaluated, not blindly injected into every prompt.

## Proposal evaluation


| Requirements                                      | Evaluation                                                                                                                                                                                |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Team-shared memory**                    | Most LLM tools are individual-session oriented; team memory solves reuse, onboarding, and decision continuity.                                                             |
| **Humans can save/share useful threads**  | Sharing creates a reviewable memory artifact          |
| **MCP interface for agents**              | Correct direction. MCP is designed around servers exposing tools, resources, and prompts, and its architecture separates host, client, and server concerns.  |
| **UI for human inspection**        | Good. Memory must be inspectable, editable, deprecated, and auditable by humans.                                                                                                          |
| **GraphQL API**                           | Good for UI/admin/query composition.                                                                 |
| **Plaintext docs + SQLite/vector SQLite** | Great for MVP/local-first. Not enough alone for multi-team enterprise scale unless carefully constrained.                                                                                 |


## Design recommendations

### 1. Store “memories,” not threads

A saved thread should become:

```text
Raw thread artifact
→ extracted claims / decisions / procedures / examples
→ human or policy review
→ versioned memory objects
→ indexed retrieval units
```

Use raw threads as provenance, not as first-class context. The memory object should be small, typed, and attributable.

Recommended memory types:

| Type                | Example                                             |
| ------------------- | --------------------------------------------------- |
| `decision`          | “We use SvelteKit for the admin UI because…”        |
| `procedure`         | “How to release the agent runtime.”                 |
| `project_fact`      | “Service X owns team-memory ingestion.”             |
| `coding_convention` | “Use Drizzle migrations for schema changes.”        |
| `prompt_pattern`    | “Prompt template for debugging retrieval misses.”   |
| `failure_lesson`    | “Why the previous vector-only retriever failed.”    |
| `open_question`     | “Need to decide whether to use Qdrant or pgvector.” |
| `skill_candidate`   | Candidate generated from high-confidence memories.  |

### 2. Add governance before retrieval

This product will become dangerous if any team member can inject global memory into everyone’s agents. Treat retrieved memory as **untrusted input**. OWASP’s LLM guidance explicitly calls out prompt injection and vector/embedding weaknesses as LLM application risks, and notes that RAG/fine-tuning do not fully mitigate prompt injection. ([OWASP Foundation][5])

Minimum governance fields:

```ts
Memory {
  id
  type
  title
  summary
  body
  source_artifact_id
  source_span
  author_id
  owner_team_id
  visibility: private | team | org | public
  status: draft | approved | deprecated | rejected
  confidence: low | medium | high
  validity: active | stale | superseded
  supersedes_memory_id?
  created_at
  updated_at
  expires_at?
  tags[]
  project_ids[]
  acl_policy_id
}
```

### 3. Separate GraphQL and MCP responsibilities

Use **GraphQL for humans and admin workflows**:

```text
Svelte UI → GraphQL API → memory CRUD, review, search, audit, analytics
```

Use **MCP for agents**:

```text
Agent / IDE / LLM tool → MCP server → retrieve_memory / get_prompt / read_resource / create_memory_candidate
```

MCP supports resources, prompts, and tools, so the engine can expose memory both as retrievable data and as reusable prompt/skill templates.

## Architecture diagram:

```text
                 ┌──────────────────────────┐
                 │      UI   review         │
                 │      edit, search        │
                 └────────────┬─────────────┘
                              │ GraphQL
                              ▼
┌──────────────────────────────────────────────────────────┐
│                  Context Engine Core                     │
│                                                          │
│  Memory service   Policy service   Retrieval service     │
│  Skill service    Audit service    Evaluation service    │
└────────────┬───────────────────────────────┬─────────────┘
             │                               │
             │ MCP                           │ ingestion API
             ▼                               ▼
┌───────────────────────┐          ┌───────────────────────────┐
│ Agents / IDEs / LLMs  │          │ Thread/doc importers      │
│ retrieve_memory       │          │ manual notes, docs, chat  │
│ get_skill_prompt      │          │                           │
└───────────────────────┘          └───────────┬───────────────┘
                                               ▼
                              ┌───────────────────────────┐
                              │ Distillation pipeline     │
                              │ classify, summarize,      │
                              │ PII scan, dedupe, review  │
                              └───────────┬───────────────┘
                                          ▼
        ┌────────────────────────────────────────────────────┐
        │ Stores                                             │
        │ - raw artifacts: plaintext/markdown/object storage │
        │ - relational metadata: SQLite/Postgres             │
        │ - lexical index: SQLite FTS5 / Postgres FTS        │
        │ - vector index: sqlite-vec / pgvector / Qdrant     │
        │ - audit logs + retrieval traces                    │
        └────────────────────────────────────────────────────┘
```

## Retrieval architecture

The retrieval path should be multi-stage:

```text
agent request
→ identity + ACL scope
→ query rewrite / intent classification
→ dense retrieval + lexical retrieval
→ metadata filters: project, team, freshness, memory type
→ fusion
→ reranking
→ conflict detection
→ context packing
→ ContextPacket returned to agent
```

The reason to use both lexical and vector retrieval is practical: vector search captures semantic similarity, while lexical search catches exact names, IDs, commands, filenames, and project-specific terms.

* Qdrant’s documentation explicitly supports dense+sparse hybrid queries and multi-stage retrieval;
* SQLite FTS5 gives a simple lexical baseline;
* pgvector supports exact and approximate nearest-neighbor search with HNSW/IVFFlat inside Postgres.

The agent should receive a structured packet, not a blob:

```json
{
  "query": "How should I design the context engine?",
  "scope": {
    "team": "platform",
    "project": "context-engine"
  },
  "memories": [
    {
      "id": "mem_123",
      "type": "decision",
      "title": "Use MCP as primary agent interface",
      "summary": "...",
      "evidence": "...",
      "source": {
        "artifact_id": "thread_456",
        "span": "messages 12-18"
      },
      "confidence": "high",
      "status": "approved",
      "updated_at": "2026-05-04"
    }
  ],
  "conflicts": [],
  "recommended_prompt_additions": [
    "Use the approved team memory objects below as context. Prefer newer decisions over older ones."
  ]
}
```

## Storage

### MVP

SQLite, markdown/plaintext files, and `sqlite-vec`.

| Layer          | MVP choice                                          |
| -------------- | --------------------------------------------------- |
| Metadata       | SQLite                                              |
| Raw artifacts  | Markdown/plaintext files, content-addressed by hash |
| Lexical search | SQLite FTS5                                         |
| Vector search  | `sqlite-vec`                                        |
| Queue          | SQLite-backed job table or lightweight worker       |
| UI             | SvelteKit                                           |
| API            | GraphQL Yoga/Apollo                                 |
| MCP            | Separate MCP server process                         |

SQLite FTS5 is an official SQLite full-text search module. ([SQLite][8]) `sqlite-vec` is a small pre-v1 SQLite vector extension that stores and queries float/int8/binary vectors in virtual tables;

### Production path

Move to:

| Layer                  | Production choice                                                      |
| ---------------------- | ---------------------------------------------------------------------- |
| Metadata + ACL + audit | Postgres                                                               |
| Vector                 | pgvector for simple deployment, Qdrant for heavier retrieval/filtering |
| Raw artifacts          | S3/MinIO/GCS                                                           |
| Worker queue           | Temporal, Faktory, Celery, BullMQ, or similar                          |
| Auth                   | OIDC + service tokens                                                  |
| Policy                 | OpenFGA, OPA, or app-level RBAC/ABAC                                   |

For a small team, **Postgres + pgvector** is probably the best production default because memory metadata, ACLs, audit logs, and embeddings live close together. pgvector supports exact search plus HNSW/IVFFlat approximate indexes, while retaining Postgres features like ACID transactions and joins. ([GitHub][11])

Choose **Qdrant** when filtering, multiple vector spaces, hybrid search, or multi-stage retrieval becomes central. Qdrant supports dense/sparse hybrid queries and payload-aware filtering with HNSW-oriented indexing. ([Qdrant][7])

## MCP design

Interface definition.

```ts
tools:
  retrieve_memory(query, scope, memory_types?, max_items?, freshness?)
  create_memory_candidate(source_thread, proposed_type?, visibility?)
  get_memory(id)
  list_memory_conflicts(project_id)
  get_skill_prompt(skill_id, task_context?)
  suggest_skill_from_memories(project_id, objective)

resources:
  memory://team/{team_id}/project/{project_id}
  memory://memory/{memory_id}
  skill://skill/{skill_id}

prompts:
  "use_team_memory"
  "distill_thread_to_memory"
  "generate_skill_from_memory"
  "review_memory_conflict"
```

Do **not** expose arbitrary GraphQL execution as an MCP tool. Give agents narrow, intention-revealing tools. This reduces prompt-injection blast radius and makes retrieval logs much easier to audit.

## Skill generation approach

Flow:

```text
approved memories
→ cluster by task/project
→ generate candidate skill
→ run eval examples
→ human review
→ versioned skill release
→ expose through MCP prompt/resource
```

A skill should not be “whatever the latest thread said.” It should be a versioned artifact:

```ts
Skill {
  id
  name
  version
  parent_skill_id
  supersedes_skill_id?
  description
  source_memory_ids[]
  prompt_template
  required_tools[]
  eval_cases[]
  owner_team_id
  status: draft | approved | deprecated | rejected
  is_latest_approved
  review_notes?
}
```

Skill publication is an explicit review workflow. Generated or manually created versions start as `draft`. Approving a draft marks it as the lineage's `is_latest_approved` version and atomically clears that marker from older versions; if the draft supersedes an approved predecessor, that predecessor is deprecated. Rejecting or deprecating a skill keeps the record for auditability and can include review notes. Version creation, approval, rejection, and deprecation emit skill audit events for UI/admin inspection.

MCP skill-name lookup resolves only the latest approved version. Agents can still request a skill by id, but they do not choose arbitrary GraphQL queries or draft versions by name.

This aligns with the broader retrieval literature: retrieved context can improve factuality, but systems need evaluation, critique, and correction loops rather than blind context injection. ([ScienceStack][3])

## Human UI: what it must show

The Svelte UI should show:

| View                | Purpose                                      |
| ------------------- | -------------------------------------------- |
| Inbox               | New memory candidates from shared threads    |
| Memory graph        | Related, superseded, conflicting memories    |
| Review queue        | Approve/reject/edit extracted memories       |
| Source viewer       | Show memory next to original thread span     |
| Agent usage         | Which agents used which memories             |
| Conflict dashboard  | Same project, contradictory decisions        |
| Staleness dashboard | Memories not touched in 30/60/90 days        |
| Skill builder       | Convert approved memories into skill prompts |
| Evaluation panel    | Retrieval quality, faithfulness, latency     |

## Evaluation plan

Track component-level metrics, not only “agent answered well.”

| Layer           | Metrics                                                                   |
| --------------- | ------------------------------------------------------------------------- |
| Retrieval       | recall@k, precision@k, nDCG, MRR                                          |
| Context quality | context relevance, duplication rate, conflict rate                        |
| Generation      | faithfulness, citation accuracy, answer relevance                         |
| Human workflow  | approval rate, edit distance, stale memory rate                           |
| Agent impact    | prompt token savings, task success, correction rate                       |
| Security        | ACL violations blocked, poisoned-memory detection, prompt-injection tests |
| Ops             | p50/p95 latency, index size, ingestion delay, cost/query                  |

RAGAS and ARES both emphasize that RAG evaluation has multiple dimensions: context relevance, answer faithfulness, and answer relevance. ([Hugging Face][12]) NIST’s AI RMF is also a good governance frame because it pushes systems to map, measure, manage, and govern AI risks across the lifecycle. ([NIST][13])

## Best implementation path

### Phase 1 — Local/team MVP

Build:

```text
SvelteKit UI
GraphQL API
SQLite metadata DB
SQLite FTS5
sqlite-vec
MCP server
single worker process
manual review workflow
```

Support only:

```text
create memory candidate
approve memory
search memory
retrieve memory over MCP
generate skill draft
```

---

[1]: https://aclanthology.org/2024.tacl-1.9/?utm_source=chatgpt.com "Lost in the Middle: How Language Models Use Long Contexts - ACL Anthology"
[2]: https://arxiv.gg/paper/2310.08560?utm_source=chatgpt.com "MemGPT: Towards LLMs as Operating Systems - arXiv Cache"
[3]: https://www.sciencestack.ai/paper/2310.11511v1?utm_source=chatgpt.com "Self-RAG: Learning to Retrieve, Generate, and Critique through Self-Reflection (arXiv:2310.11511v1) - ScienceStack"
[4]: https://modelcontextprotocol.io/specification/2025-06-18/basic/index?utm_source=chatgpt.com "Overview - Model Context Protocol"
[5]: https://owasp.org/www-project-top-10-for-large-language-model-applications/assets/PDF/OWASP-Top-10-for-LLMs-v2025.pdf?utm_source=chatgpt.com "OWASP Top 10 for"
[6]: https://modelcontextprotocol.io/specification/2025-06-18/basic/authorization?utm_source=chatgpt.com "Authorization - Model Context Protocol"
[7]: https://qdrant.tech/documentation/concepts/hybrid-queries/?utm_source=chatgpt.com "Hybrid Queries - Qdrant"
[8]: https://www.sqlite.org/fts5.html?utm_source=chatgpt.com "SQLite FTS5 Extension"
[9]: https://github.com/asg017/sqlite-vec?utm_source=chatgpt.com "GitHub - asg017/sqlite-vec: A vector search SQLite extension that runs anywhere! · GitHub"
[10]: https://github.com/asg017/sqlite-vss?utm_source=chatgpt.com "GitHub - asg017/sqlite-vss: A SQLite extension for efficient vector search, based on Faiss! · GitHub"
[11]: https://github.com/pgvector/pgvector?utm_source=chatgpt.com "GitHub - pgvector/pgvector: Open-source vector similarity search for Postgres · GitHub"
[12]: https://huggingface.co/papers/2309.15217?utm_source=chatgpt.com "Paper page - RAGAS: Automated Evaluation of Retrieval Augmented Generation"
[13]: https://www.nist.gov/itl/ai-risk-management-framework?utm_source=chatgpt.com "AI Risk Management Framework | NIST"
[14]: https://graphrag.com/appendices/research/2404.16130/?utm_source=chatgpt.com "From Local to Global: A Graph RAG Approach to Query-Focused Summarization | GraphRAG"
