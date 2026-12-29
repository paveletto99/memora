# Agent retrieval

Agents retrieve team memory through the MCP `retrieve_memory` tool and get a ContextPacket of approved, in-scope memories with excerpts, retrieval signals, omitted counts, conflicts, and prompt hints. Every retrieval writes a retrieval trace that reviewers can audit.

## Sub-features

- `retrieve-packet` returns a ContextPacket for a query within the caller's team and projects.
- `retrieve-lifecycle` excludes draft, rejected, deprecated, expired, and superseded memory.
- `retrieve-scope` rejects teams and projects outside the caller's scope with `UnauthorizedError`.
- `retrieve-trace` persists the lexical, dense, fused, and final IDs per retrieval, visible in GraphQL and the Audit / Traces view.

## How to get to it (user POV)

- An MCP client connected to `<mcp-url>/mcp` calls `tools/call` with `retrieve_memory`.
- GraphQL query `retrievalTraces(input: {teamId, projectId, limit})` for reviewers.
- Web console: `Audit / Traces`, select a trace.

## Driving it with memora-verify

Preconditions:

- A healthy run.
- One approved and indexed memory, one draft, and one rejected memory exist (see the earlier recipes, or run `scripts/demo-journey.sh`).

- **List tools.** Run `node $V mcp list-tools tools/list`. Seven tools, including `retrieve_memory` and `create_memory_candidate`.
- **Retrieve.** Run `node $V mcp retrieve tools/call '{"name":"retrieve_memory","arguments":{"query":"How should agents retrieve team memory safely?","teamId":"team-context-engine","projectIds":["memora"],"memoryTypes":["decision","procedure","project_fact"],"maxItems":5,"freshness":{"includeDeprecated":false}}}'`. `result.structuredContent.memories[].memoryId` contains the approved memory and neither the draft nor the rejected one; `promptHints` is non-empty; `scope.teamId` is `team-context-engine`.
- **Scope: team.** Run the same call with `"teamId":"other-team"` and `--allow-errors`. `result.isError` is `true` and the text starts with `UnauthorizedError: Caller is not authorized for team other-team.`
- **Scope: project.** Run it with `"projectIds":["secret-project"]` and `--allow-errors`. `UnauthorizedError` for project `secret-project`.
- **Trace.** Run `node $V graphql traces 'query T($input: ListRetrievalTracesInput!) { retrievalTraces(input: $input) { id query finalMemoryIds lexicalResultIds denseResultIds } }' '{"input":{"teamId":"team-context-engine","projectId":"memora","limit":20}}'`. A trace with the query and the approved memory in `finalMemoryIds`.
- **Proof.** Run `node $V web traces --open / --click "Audit / Traces" --expect-text "How should agents retrieve team memory safely?" --aria audit-traces --screenshot audit-traces`. The trace detail shows caller `verify-agent` and the lexical, fused, and final IDs.

## Gotchas

- MCP results carry the packet twice: JSON text in `content[0].text` and the object in `structuredContent`. Assert on `structuredContent`.
- A tool-level failure is a successful JSON-RPC response with `result.isError: true`; without `--allow-errors` the helper exits 1 on it.
- Rejected scope requests write no retrieval trace, so `retrievalTraces` cannot prove a scope rejection; the tool error is the proof.
- Approved but unindexed memory is not retrievable. An empty `memories` list right after approval usually means the chunking job has not run.
- With `--seed`, the demo memories also match retrieval queries. Assert on specific IDs, not on counts.
