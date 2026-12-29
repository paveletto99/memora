# Indexing and search

Approved memory becomes searchable after a chunking job writes its chunks, which the SQLite FTS triggers index for lexical retrieval. Reviewers search approved memory through GraphQL or the web console's Search view.

## Sub-features

- `index-queue` queues a `memory_chunking` job (plus `vector_indexing` when requested) from GraphQL, Search, or the Artifact Viewer.
- `index-run` runs the chunking job with the worker and writes `memory_chunks` rows carrying the memory's status.
- `search-graphql` ranks approved memory for a query with `searchMemories`.
- `search-web` filters approved memories in the Search view by text and memory type.

## How to get to it (user POV)

- GraphQL mutation `enqueueMemoryIndexingJobs(input: {memoryId, teamId, includeVectorIndexing})`.
- Web console: `Search`, type in `query`, then `Index` on a row.
- Web console: `Artifact Viewer`, `Queue indexing` on a linked approved memory.
- GraphQL query `searchMemories(input: {query, teamId, projectId, status: approved, limit})`.

## Driving it with memora-verify

Preconditions:

- A healthy run launched with `--web`.
- An approved memory exists (see [memory review](./memory-review.md)).

- **Queue from GraphQL.** Run `node $V graphql enqueue-indexing 'mutation I($input: EnqueueMemoryIndexingJobsInput!) { enqueueMemoryIndexingJobs(input: $input) { id type status memoryId } }' '{"input":{"memoryId":"<memory-id>","teamId":"team-context-engine","includeVectorIndexing":false}}'`. One `memory_chunking` job, `queued`.
- **Queue from Search.** Run `node $V web index --open / --click "Search" --fill "query=<memory title>" --expect-text "<memory title>" --click "Index" --expect-text "Review action completed."`. `jobRuns` lists a queued `memory_chunking` job for that memory.
- **Run the worker.** Run `node $V worker run-chunking <job-id>` or `node $V worker drain --limit 10`. Exit 0; `jobRuns` shows `succeeded`.
- **Confirm chunks.** Run `node $V sql chunks "SELECT id, memory_status, token_count FROM memory_chunks WHERE memory_id = '<memory-id>'"`. At least one row, all `approved`.
- **Search through GraphQL.** Run `node $V graphql search 'query S($input: SearchMemoriesInput!) { searchMemories(input: $input) { id title status } }' '{"input":{"query":"How should agents retrieve memory?","teamId":"team-context-engine","projectId":"memora","status":"approved","limit":5}}'`. The memory is listed.
- **Proof.** Retrieve the memory through MCP ([agent retrieval](./agent-retrieval.md)); the ContextPacket `memories[].chunkId` names the new chunk.

## Gotchas

- The Search view filters the approved list client-side by substring of title and excerpt, starting from the query `retrieval scope`. Fill `query` first or the memory may be hidden behind `No approved memories match the current filters.`
- `--click "Index"` takes the first visible row; filter to a unique title so the click hits the intended memory, and check `matches` in the transcript.
- `includeVectorIndexing: true` adds a `vector_indexing` job that embeds chunks with the built-in deterministic provider into the sqlite-vec table `memory_chunk_vectors`. MCP uses dense search only when `MEMORA_MCP_ENABLE_VECTOR_SEARCH=true`, which launch does not set, and `sql` cannot read `vec0` tables (`no such module: vec0`); prove vector work through job status.
- Enqueueing while the memory's jobs are still queued returns the existing jobs. Running chunking again for an indexed memory succeeds without duplicating chunks; chunk IDs are `<memory-id>:chunk:<n>`.
