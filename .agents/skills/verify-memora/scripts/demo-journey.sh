#!/usr/bin/env bash
# Drives the DEMO.md journey end to end against the current verification run (start one with
# `memora-verify.mjs launch --web`) and stops at the first broken expectation. Every request,
# response, worker run, SQL check, transcript, screenshot, and ARIA snapshot lands in the run's
# evidence directory. Requires jq.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
team=team-context-engine
project=memora
step=preflight

v() { node "$here/memora-verify.mjs" "$@"; }

trap 'echo "FAIL during step: $step (evidence: $(v path evidence 2>/dev/null || echo unknown))" >&2' ERR

# expect <description> <jq-filter> <json> [jq args...]
expect() {
  local description=$1 filter=$2 json=$3
  shift 3
  if ! jq -e "$@" "$filter" <<<"$json" >/dev/null; then
    echo "FAIL: $description" >&2
    head -c 3000 <<<"$json" >&2
    echo >&2
    exit 1
  fi
  echo "ok: $description"
}

graphql() { v graphql "$@"; }
mcp_tool() {
  local label=$1 name=$2 arguments=$3
  shift 3
  v mcp "$label" tools/call "$(jq -cn --arg name "$name" --argjson arguments "$arguments" '{name: $name, arguments: $arguments}')" "$@"
}
job_status() {
  graphql "$1" 'query Jobs($input: ListJobRunsInput!) { jobRuns(input: $input) { id type status errorMessage memoryId sourceArtifactId } }' \
    "$(jq -cn --arg team "$team" --arg project "$project" '{input: {teamId: $team, projectId: $project, limit: 50}}')"
}
memories_with_status() {
  graphql "$1" 'query Memories($input: SearchMemoriesInput!) { searchMemories(input: $input) { id title status reviewedBy sourceArtifactId } }' \
    "$(jq -cn --arg team "$team" --arg project "$project" --arg status "$2" '{input: {teamId: $team, projectId: $project, status: $status, limit: 50}}')"
}
retrieve() {
  mcp_tool "$1" retrieve_memory "$(jq -cn --arg team "$team" --arg project "$project" --arg query "$2" \
    '{query: $query, teamId: $team, projectIds: [$project], memoryTypes: ["decision", "procedure", "project_fact"], maxItems: 5, freshness: {includeDeprecated: false}}')"
}

step=doctor
v doctor >/dev/null
v path web >/dev/null || { echo "The journey needs the web UI; launch with --web." >&2; exit 1; }
echo "ok: doctor healthy, web UI running"

step="register artifact"
artifacts=$(v path artifacts)
mkdir -p "$artifacts/demo-artifacts"
cat >"$artifacts/demo-artifacts/retrieval-design-thread.md" <<'EOF'
# Retrieval Design Thread

Decision: agents must retrieve team memory through MCP tools, not arbitrary GraphQL queries.

Procedure: default retrieval should use lexical search and dense search, combine results with weighted reciprocal rank fusion, rerank, deduplicate, detect conflicts, and return a ContextPacket.

Scope rule: retrieval must enforce user, team, project, visibility, freshness, and status filters. Approved memory is retrievable by default; draft, rejected, expired, and superseded memory is not.
EOF
response=$(graphql create-artifact 'mutation CreateArtifact($input: CreateMemoryArtifactInput!) { createMemoryArtifact(input: $input) { id title rawTextPath teamId projectId createdBy } }' \
  "$(jq -cn --arg team "$team" --arg project "$project" '{input: {sourceType: "llm_thread", title: "Retrieval design thread", rawTextPath: "demo-artifacts/retrieval-design-thread.md", contentHash: "verify-retrieval-design-thread-001", teamId: $team, projectId: $project, suggestedVisibility: "team"}}')")
expect "artifact created by the API caller" '.data.createMemoryArtifact.createdBy == "verify-reviewer"' "$response"
artifact_id=$(jq -r '.data.createMemoryArtifact.id' <<<"$response")
response=$(v sql artifact-row "SELECT id, raw_text_path, suggested_visibility FROM memory_artifacts WHERE id = '$artifact_id'")
expect "artifact row stores a path, not the raw text" 'length == 1 and .[0].raw_text_path == "demo-artifacts/retrieval-design-thread.md"' "$response"

step="queue extraction from the Artifact Viewer"
v web queue-extraction --open / --click "Artifact Viewer" --expect-text "Retrieval design thread" \
  --click "Queue extraction" --expect-text "Review action completed." >/dev/null
response=$(job_status jobs-after-queue-extraction)
expect "extraction job queued for the artifact" \
  '[.data.jobRuns[] | select(.type == "memory_candidate_extraction" and .status == "queued" and .sourceArtifactId == $artifact)] | length == 1' \
  "$response" --arg artifact "$artifact_id"
extraction_job=$(jq -r --arg artifact "$artifact_id" '.data.jobRuns[] | select(.type == "memory_candidate_extraction" and .sourceArtifactId == $artifact) | .id' <<<"$response")

step="run extraction worker"
v worker run-extraction "$extraction_job" >/dev/null
response=$(job_status jobs-after-extraction)
expect "extraction job succeeded" '.data.jobRuns[] | select(.id == $job) | .status == "succeeded"' "$response" --arg job "$extraction_job"
response=$(memories_with_status drafts-after-extraction draft)
expect "worker created a draft from the artifact" '[.data.searchMemories[] | select(.sourceArtifactId == $artifact)] | length == 1' \
  "$response" --arg artifact "$artifact_id"
memory_id=$(jq -r --arg artifact "$artifact_id" '.data.searchMemories[] | select(.sourceArtifactId == $artifact) | .id' <<<"$response")

step="draft is not retrievable"
response=$(retrieve retrieve-before-approval "How should agents retrieve team memory safely?")
expect "MCP retrieval excludes the draft" '[.result.structuredContent.memories[].memoryId] | index($memory) == null' \
  "$response" --arg memory "$memory_id"

step="edit the draft in the Memory Editor"
v web edit-draft --open / --click "Review Queue" --expect-text "Retrieval design thread" --click "Edit candidate" \
  --fill "title=Agents retrieve memory through MCP tools" --click "Save draft" --expect-text "Draft candidate saved." >/dev/null
response=$(memories_with_status drafts-after-edit draft)
expect "draft title saved and still draft" '.data.searchMemories[] | select(.id == $memory) | .title == "Agents retrieve memory through MCP tools"' \
  "$response" --arg memory "$memory_id"

step="approve through GraphQL"
response=$(graphql approve-memory 'mutation Approve($id: ID!, $reviewNotes: String) { approveMemory(id: $id, reviewNotes: $reviewNotes) { id status reviewedBy reviewNotes } }' \
  "$(jq -cn --arg id "$memory_id" '{id: $id, reviewNotes: "Approved during verification."}')")
expect "memory approved by the API caller" '.data.approveMemory | .status == "approved" and .reviewedBy == "verify-reviewer"' "$response"

step="index through GraphQL and the worker"
response=$(graphql enqueue-indexing 'mutation EnqueueIndexing($input: EnqueueMemoryIndexingJobsInput!) { enqueueMemoryIndexingJobs(input: $input) { id type status memoryId } }' \
  "$(jq -cn --arg memory "$memory_id" --arg team "$team" '{input: {memoryId: $memory, teamId: $team, includeVectorIndexing: false}}')")
expect "one chunking job queued" '.data.enqueueMemoryIndexingJobs | length == 1 and .[0].type == "memory_chunking"' "$response"
v worker run-chunking "$(jq -r '.data.enqueueMemoryIndexingJobs[0].id' <<<"$response")" >/dev/null
response=$(v sql chunks-for-memory "SELECT id, memory_status, token_count FROM memory_chunks WHERE memory_id = '$memory_id'")
expect "approved chunks written" 'length >= 1 and all(.[]; .memory_status == "approved")' "$response"

step="search approved memory through GraphQL"
response=$(graphql search-approved 'query Search($input: SearchMemoriesInput!) { searchMemories(input: $input) { id title status } }' \
  "$(jq -cn --arg team "$team" --arg project "$project" '{input: {query: "How should agents retrieve memory?", teamId: $team, projectId: $project, status: "approved", limit: 5}}')")
expect "GraphQL search finds the approved memory" '[.data.searchMemories[].id] | index($memory) != null' "$response" --arg memory "$memory_id"

step="retrieve through MCP"
response=$(v mcp list-tools tools/list)
expect "MCP lists the agent tools" \
  '[.result.tools[].name] | contains(["create_memory_candidate", "get_memory", "get_memory_artifact", "get_skill_prompt", "list_memory_conflicts", "retrieve_memory", "suggest_skill_from_memories"])' \
  "$response"
response=$(retrieve retrieve-after-indexing "How should agents retrieve team memory safely?")
expect "ContextPacket contains the approved memory" \
  '.result.structuredContent | ([.memories[].memoryId] | index($memory) != null) and (.promptHints | length > 0) and (.scope.teamId == "team-context-engine")' \
  "$response" --arg memory "$memory_id"
response=$(graphql retrieval-traces 'query Traces($input: ListRetrievalTracesInput!) { retrievalTraces(input: $input) { id query finalMemoryIds lexicalResultIds } }' \
  "$(jq -cn --arg team "$team" --arg project "$project" '{input: {teamId: $team, projectId: $project, limit: 20}}')")
expect "retrieval trace records the returned memory" '[.data.retrievalTraces[] | select(.finalMemoryIds | index($memory) != null)] | length >= 1' \
  "$response" --arg memory "$memory_id"

step="agent proposal stays draft"
response=$(mcp_tool create-candidate-to-reject create_memory_candidate "$(jq -cn --arg artifact "$artifact_id" --arg team "$team" --arg project "$project" \
  '{sourceArtifactId: $artifact, teamId: $team, projectId: $project, visibility: "team", proposedType: "decision", title: "Agents may query GraphQL directly", summary: "Agents can call GraphQL queries directly for memory.", body: "Contradicts the retrieval design thread; reviewers should reject it."}')")
expect "MCP candidate created as draft" '.result.structuredContent.status == "draft"' "$response"
rejected_id=$(jq -r '.result.structuredContent.memoryId' <<<"$response")
response=$(mcp_tool create-candidate-to-approve create_memory_candidate "$(jq -cn --arg artifact "$artifact_id" --arg team "$team" --arg project "$project" \
  '{sourceArtifactId: $artifact, teamId: $team, projectId: $project, visibility: "team", proposedType: "procedure", title: "Retrieval traces are audit records", summary: "Every MCP retrieval writes a retrieval trace that reviewers can audit.", body: "Use the Audit / Traces view or the retrievalTraces query to inspect them."}')")
expect "second MCP candidate created as draft" '.result.structuredContent.status == "draft"' "$response"
approved_id=$(jq -r '.result.structuredContent.memoryId' <<<"$response")

step="reject and approve in the Review Queue"
v web reject-in-review-queue --open / --click "Review Queue" --click "Agents may query GraphQL directly" \
  --expect-text "Selected draft Agents may query GraphQL directly" --click "Reject" --expect-text "Review action completed." >/dev/null
v web approve-in-review-queue --open / --click "Review Queue" --click "Retrieval traces are audit records" \
  --expect-text "Selected draft Retrieval traces are audit records" --click "Approve" --expect-text "Review action completed." >/dev/null
response=$(memories_with_status rejected-after-review rejected)
expect "web rejection persisted" '[.data.searchMemories[].id] | index($memory) != null' "$response" --arg memory "$rejected_id"
response=$(memories_with_status approved-after-review approved)
expect "web approval persisted" '.data.searchMemories[] | select(.id == $memory) | .reviewedBy == "verify-reviewer"' "$response" --arg memory "$approved_id"

step="index from the web Search view"
v web index-from-search --open / --click "Search" --fill "query=Retrieval traces are audit records" \
  --expect-text "Retrieval traces are audit records" --aria search-view --click "Index" --expect-text "Review action completed." >/dev/null
response=$(job_status jobs-after-web-index)
expect "chunking job queued from the web" '[.data.jobRuns[] | select(.type == "memory_chunking" and .memoryId == $memory and .status == "queued")] | length == 1' \
  "$response" --arg memory "$approved_id"
v worker drain-queue --limit 10 >/dev/null
response=$(job_status jobs-after-drain)
expect "no job left queued or failed" '[.data.jobRuns[] | select(.status != "succeeded")] | length == 0' "$response"
response=$(retrieve retrieve-web-indexed "Where are retrieval traces audited?")
expect "web-indexed memory is retrievable; rejected one is not" \
  '[.result.structuredContent.memories[].memoryId] | (index($approved) != null) and (index($rejected) == null)' \
  "$response" --arg approved "$approved_id" --arg rejected "$rejected_id"

step="scope enforcement"
response=$(mcp_tool retrieve-other-team retrieve_memory '{"query":"How should agents retrieve team memory safely?","teamId":"other-team","maxItems":5}' --allow-errors)
expect "MCP rejects another team" '.result.isError == true and (.result.content[0].text | test("UnauthorizedError"))' "$response"
response=$(mcp_tool retrieve-other-project retrieve_memory "$(jq -cn --arg team "$team" '{query: "How should agents retrieve team memory safely?", teamId: $team, projectIds: ["secret-project"], maxItems: 5}')" --allow-errors)
expect "MCP rejects an unlisted project" '.result.isError == true and (.result.content[0].text | test("UnauthorizedError"))' "$response"
response=$(graphql search-other-team 'query Search($input: SearchMemoriesInput!) { searchMemories(input: $input) { id } }' \
  '{"input":{"teamId":"other-team","status":"approved","limit":5}}' --allow-errors)
expect "GraphQL rejects another team" '.errors[0].extensions.code == "UnauthorizedError"' "$response"

step="inspect jobs and audit views"
v web jobs-and-audit --open / --click "Worker Jobs" --expect-text "memory candidate extraction" --expect-text "memory chunking" \
  --expect-text "succeeded" --screenshot worker-jobs --click "Audit / Traces" \
  --expect-text "How should agents retrieve team memory safely?" --aria audit-traces --screenshot audit-traces >/dev/null
echo "ok: worker jobs and audit views show the journey"

step=done
echo "Journey passed. Evidence: $(v path evidence)"
