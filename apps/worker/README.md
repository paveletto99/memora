# Memora Worker

This package runs background jobs for the Team Context Engine.

The worker is intentionally small and deterministic right now. It supports:

- ingesting artifact metadata and raw text into `MemoryArtifact`
- extracting draft memory candidates from stored artifacts
- chunking approved memories into retrieval units
- relying on SQLite FTS triggers for lexical indexing when chunks are inserted
- generating deterministic embeddings and upserting vectors through the SQLite vector repository
- detecting reviewable memory conflicts
- calculating retrieval evaluation metrics from job payloads
- generating draft skill candidates from approved memory
- updating `job_runs` status, attempts, timestamps, error messages, and metadata

Workers never approve memory and never publish skills.

## Run The Queue

From the repository root, process the next queued or retryable failed job:

```bash
MEMORA_WORKER_DATABASE_PATH=.memora/memora.sqlite \
MEMORA_WORKER_ARTIFACT_ROOT=. \
pnpm --filter @memora/worker start
```

Process more than one job in the same invocation:

```bash
MEMORA_WORKER_JOB_LIMIT=10 \
MEMORA_WORKER_DATABASE_PATH=.memora/memora.sqlite \
MEMORA_WORKER_ARTIFACT_ROOT=. \
pnpm --filter @memora/worker start
```

## Run One Job

From the repository root, build and run a queued job by ID:

```bash
MEMORA_WORKER_DATABASE_PATH=.memora/memora.sqlite \
MEMORA_WORKER_ARTIFACT_ROOT=. \
pnpm --filter @memora/worker start -- job-123
```

You can also set `MEMORA_WORKER_JOB_ID` instead of passing the job ID as an argument.

## Observability

The worker CLI runs inside `observabilityLayer` from `@memora/core/runtime`: it configures LogTape and, unless telemetry is disabled, starts OpenTelemetry and exports the worker's Effect spans. Configure OTLP with standard `OTEL_EXPORTER_OTLP_*` variables and use `OTEL_SERVICE_NAME` or `MEMORA_WORKER_SERVICE_NAME` to set the service name. The default service name is `apps-worker`.

Set `MEMORA_WORKER_TELEMETRY_ENABLED=false` to disable worker telemetry. Executed jobs emit these low-cardinality OTLP metrics:

- `worker.job.runs`: job execution count, labeled by `worker.job.type` and `worker.job.status`
- `worker.job.duration`: job execution duration in milliseconds, labeled by `worker.job.type` and `worker.job.status`

## Concrete Flow

The MVP flow is:

```text
artifact_ingestion job
	-> creates MemoryArtifact and stores raw text
	-> queues memory_candidate_extraction job
	-> extraction job creates draft memory candidate for review
```

An `artifact_ingestion` job uses `job_runs.metadata` for the artifact payload:

```json
{
	"sourceType": "llm_thread",
	"title": "Retrieval design thread",
	"rawText": "Decision: agents retrieve approved memory through MCP.",
	"suggestedVisibility": "team",
	"enqueueExtraction": true
}
```

The worker uses the job's `teamId`, `projectId`, and `createdBy` for provenance. If `rawTextPath` is omitted, it writes raw text under `artifacts/<team>/<project>/<artifact>.md` relative to `MEMORA_WORKER_ARTIFACT_ROOT`.

Artifact text is only read and written under `MEMORA_WORKER_ARTIFACT_ROOT` (the working directory when unset). A job whose `rawTextPath` resolves outside it, through `..` or an absolute path, fails with `ValidationError` without touching the file.

## Vector Indexing

Vector indexing uses the required sqlite-vec migration and extension:

```bash
MEMORA_WORKER_DATABASE_PATH=.memora/memora.sqlite \
pnpm --filter @memora/worker start -- job-embedding-123
```

Embedding/vector jobs fail inspectably in `job_runs` if a test or custom dependency injection omits the vector repository.

## Supported Job Types

- `artifact_ingestion`: requires metadata with `sourceType`, `title`, and either `rawText` or `rawTextPath`; queues extraction by default
- `memory_candidate_extraction`: requires `sourceArtifactId`
- `memory_chunking`: requires `memoryId`
- `lexical_indexing`: requires `memoryId`; currently ensures chunks exist because FTS is trigger-backed
- `embedding_generation`: requires `memoryId` and a vector repository
- `vector_indexing`: requires `memoryId` and a vector repository
- `conflict_detection`: scans approved memory for reviewable conflicts; may scope with `memoryId` and `projectId`
- `retrieval_evaluation`: requires metadata with `results` and `relevantIds`; stores metrics in job metadata
- `skill_candidate_generation`: requires `memoryId` or metadata `sourceMemoryIds`; creates draft skills only

## Retry Behavior

`queued` jobs run once per invocation unless `MEMORA_WORKER_JOB_LIMIT` is larger than `1`. Failed jobs with attempts remaining are retryable. Payload metadata is preserved when a job moves to `running` or `failed`, and success metadata records output IDs or metrics.

## Test

```bash
pnpm --filter @memora/worker test
```
