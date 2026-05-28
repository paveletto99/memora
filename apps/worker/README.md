# Memora Worker

This package runs background jobs for the Team Context Engine.

The worker is intentionally small and deterministic right now. It supports:

- extracting draft memory candidates from stored artifacts
- chunking approved memories into retrieval units
- relying on SQLite FTS triggers for lexical indexing when chunks are inserted
- generating deterministic embeddings and upserting vectors when the optional vector repository is configured
- updating `job_runs` status, attempts, timestamps, error messages, and metadata

Workers never approve memory and never publish skills.

## Run One Job

From the repository root, build and run a queued job by ID:

```bash
MEMORA_WORKER_DATABASE_PATH=.memora/memora.sqlite \
MEMORA_WORKER_ARTIFACT_ROOT=. \
pnpm --filter @memora/worker start -- job-123
```

You can also set `MEMORA_WORKER_JOB_ID` instead of passing the job ID as an argument.

## Optional Vector Indexing

Vector indexing requires the optional sqlite-vec migration and extension:

```bash
MEMORA_WORKER_ENABLE_VECTOR_SEARCH=true \
MEMORA_WORKER_DATABASE_PATH=.memora/memora.sqlite \
pnpm --filter @memora/worker start -- job-embedding-123
```

Without vector search enabled, extraction and chunking jobs still work. Embedding/vector jobs fail inspectably in `job_runs` if no vector repository is configured.

## Supported Job Types

- `memory_candidate_extraction`: requires `sourceArtifactId`
- `memory_chunking`: requires `memoryId`
- `lexical_indexing`: requires `memoryId`; currently ensures chunks exist because FTS is trigger-backed
- `embedding_generation`: requires `memoryId` and a vector repository
- `vector_indexing`: requires `memoryId` and a vector repository

## Test

```bash
pnpm --filter @memora/worker test
```
