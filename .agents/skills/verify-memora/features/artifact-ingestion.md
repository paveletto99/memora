# Artifact ingestion

A reviewer registers a raw LLM thread as a memory artifact, queues candidate extraction, and the worker turns the artifact text into one draft memory candidate that waits for review.

## Sub-features

- `artifact-register` stores artifact metadata and a raw text path, never the text itself, and audits `memory_artifact_created`.
- `extraction-queue` queues a `memory_candidate_extraction` job from GraphQL or the Artifact Viewer.
- `extraction-run` processes the job with the worker CLI, by job ID or from the queue.
- `extraction-draft` creates a `draft` memory linked to the artifact.

## How to get to it (user POV)

- GraphQL mutation `createMemoryArtifact` (no web form registers artifacts).
- Web console: `Artifact Viewer`, select the artifact, `Queue extraction`.
- GraphQL mutation `enqueueMemoryCandidateExtractionJob`.
- Worker CLI with a job ID, or with `MEMORA_WORKER_JOB_LIMIT` to drain the queue.
- Web console: `Worker Jobs` shows queued, running, succeeded, failed, and canceled jobs.

## Driving it with memora-verify

Preconditions:

- A healthy run launched with `--web`.
- The source file exists: `mkdir -p "$(node $V path artifacts)/demo-artifacts"` and write `retrieval-design-thread.md` there (DEMO.md step 6 has the text).

- **Register.** Run `node $V graphql create-artifact 'mutation CreateArtifact($input: CreateMemoryArtifactInput!) { createMemoryArtifact(input: $input) { id title rawTextPath createdBy } }' '{"input":{"sourceType":"llm_thread","title":"Retrieval design thread","rawTextPath":"demo-artifacts/retrieval-design-thread.md","contentHash":"verify-001","teamId":"team-context-engine","projectId":"memora","suggestedVisibility":"team"}}'`. The response has an `id` and `createdBy: "verify-reviewer"`.
- **Confirm storage.** Run `node $V sql artifact-row "SELECT id, raw_text_path FROM memory_artifacts WHERE id = '<artifact-id>'"`. One row with the relative path; the table has no text column.
- **Queue from the web.** Run `node $V web queue-extraction --open / --click "Artifact Viewer" --expect-text "Retrieval design thread" --click "Queue extraction" --expect-text "Review action completed."`. Exit 0.
- **Queue from GraphQL.** Run `node $V graphql enqueue-extraction 'mutation E($input: EnqueueMemoryCandidateExtractionJobInput!) { enqueueMemoryCandidateExtractionJob(input: $input) { id type status sourceArtifactId } }' '{"input":{"sourceArtifactId":"<artifact-id>","teamId":"team-context-engine"}}'`. Status `queued`; if the web step already queued a job for this artifact, the same job ID comes back.
- **Run the worker.** Run `node $V worker run-extraction <job-id>` (or `node $V worker drain --limit 10`). Exit code 0 and the log line `finished with status succeeded`.
- **Proof.** Run `node $V graphql jobs 'query J($input: ListJobRunsInput!) { jobRuns(input: $input) { id type status errorMessage sourceArtifactId } }' '{"input":{"teamId":"team-context-engine","projectId":"memora","limit":20}}'` (job `succeeded`), then list drafts with `searchMemories(input: {teamId, projectId, status: draft})`: one draft whose `sourceArtifactId` is the artifact. Then `node $V web jobs --open / --click "Worker Jobs" --expect-text "memory candidate extraction" --expect-text "succeeded" --screenshot worker-jobs`.

## Gotchas

- Relative `rawTextPath` values resolve against the run's artifact root, not the repo. A file written elsewhere makes the job fail with a read error in `errorMessage`.
- Extraction is idempotent per artifact: enqueueing while a job is queued returns that job, and running extraction again after it succeeded creates no second draft. Register a new artifact to get a fresh draft.
- The Artifact Viewer selects the first artifact by default; with several artifacts, click the artifact's row first.
- Job types render with spaces in the web console (`memory candidate extraction`), underscores in GraphQL.
- The `Worker Jobs` navigation count shows active (queued or running) jobs only; `0` with finished jobs is expected.
