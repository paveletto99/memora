# Agent proposals

Agents propose reusable knowledge through the MCP `create_memory_candidate` tool. The proposal is always stored as a `draft` linked to a source artifact and waits for human review; agents can read memories and artifact metadata but never raw artifact text.

## Sub-features

- `propose-draft` creates a draft memory candidate from an artifact with title, summary, body, type, and visibility.
- `propose-review` shows the proposal in the web Review Queue for a human decision.
- `read-memory` returns one memory and its chunks through `get_memory`.
- `read-artifact` returns artifact metadata through `get_memory_artifact` without the raw text.

## How to get to it (user POV)

- An MCP client calls `tools/call` with `create_memory_candidate`, `get_memory`, or `get_memory_artifact`.
- Web console: `Review Queue` lists the proposal.

## Driving it with memora-verify

Preconditions:

- A healthy run launched with `--web`.
- An artifact exists (see [artifact ingestion](./artifact-ingestion.md)).

- **Propose.** Run `node $V mcp propose tools/call '{"name":"create_memory_candidate","arguments":{"sourceArtifactId":"<artifact-id>","teamId":"team-context-engine","projectId":"memora","visibility":"team","proposedType":"decision","title":"Agents retrieve memory through MCP","summary":"Agents must retrieve team memory through MCP tools, not arbitrary GraphQL queries.","body":"This keeps retrieval scoped, auditable, and aligned with the ContextPacket contract."}}'`. `result.structuredContent` is `{"memoryId": "...", "status": "draft"}`.
- **Not retrievable yet.** Run `retrieve_memory` for `How should agents retrieve team memory safely?` ([agent retrieval](./agent-retrieval.md)). The new `memoryId` is absent.
- **Visible to reviewers.** Run `node $V web proposal --open / --click "Review Queue" --click "Agents retrieve memory through MCP" --expect-text "Selected draft Agents retrieve memory through MCP" --screenshot proposal`. The detail panel shows the artifact ID under provenance.
- **Read back.** Run `node $V mcp get-memory tools/call '{"name":"get_memory","arguments":{"memoryId":"<memory-id>"}}'` and `node $V mcp get-artifact tools/call '{"name":"get_memory_artifact","arguments":{"artifactId":"<artifact-id>"}}'`. `get_memory` returns `{memory, chunks}` with `memory.status: "draft"`; `get_memory_artifact` returns `{artifact}` metadata only.
- **Proof.** GraphQL `searchMemories` with `status: draft` lists the proposal with `sourceArtifactId` set; nothing about it is `approved` until a reviewer acts ([memory review](./memory-review.md)).

## Gotchas

- The MCP caller (`verify-agent`) differs from the API caller (`verify-reviewer`): the draft's `created_by` is `verify-agent`, and `reviewedBy` is whoever approves it.
- `create_memory_candidate` requires `sourceArtifactId`, `teamId`, and `visibility`. An unknown artifact returns `isError: true` with `NotFoundError: Memory artifact <id> was not found.`
- `get_memory_artifact` returns metadata including `rawTextPath`, never the text. A response containing artifact body text is a defect.
- Proposals are not deduplicated. Rerunning a recipe creates another draft with the same title, which makes `--click "<title>"` ambiguous; use distinct titles per run or start a fresh run.
- Creating a candidate writes no audit event; only review decisions and artifact registration are audited.
