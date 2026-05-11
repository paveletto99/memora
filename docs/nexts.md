## Phase 2 — Reliable team product

Add:

```text
OIDC auth
team/project ACLs
audit logs
memory status lifecycle
conflict detection
reranker
retrieval eval set
skill versioning
```

## Phase 3 — Scale

Move to:

```text
Postgres + pgvector or Qdrant
object storage
async workers
policy engine
multi-tenant isolation
observability
automated eval gates
```

GraphRAG should be optional and later. It is useful for global questions over a whole corpus, but it adds graph-construction complexity and is not necessary for your first version. The GraphRAG paper is strongest for corpus-level summarization and broad sensemaking questions, not ordinary memory lookup. ([GraphRAG][14])