# Memory review

A human reviewer inspects draft candidates, edits them, and approves or rejects them. Only approved memory becomes eligible for indexing and default retrieval; review decisions record the reviewer and are audited.

## Sub-features

- `review-select` selects a draft in the Review Queue and shows its summary, provenance, and reviewer notes.
- `review-approve` approves the selected draft (`Approve` in the detail panel or `Approve selected` in the header).
- `review-reject` rejects the selected draft.
- `review-edit` edits title, type, visibility, confidence, summary, body, and notes in the Memory Editor and saves the draft.
- `review-graphql` performs the same decisions through `approveMemory`, `rejectMemory`, and `updateMemoryCandidate`.

## How to get to it (user POV)

- Web console: `Review Queue`, click a candidate title, then `Approve`, `Reject`, `Edit candidate`, or `Open artifact`.
- Web console: `Memory Editor` (or `Edit candidate`), change fields, then `Save draft` or `Approve`.
- GraphQL mutations `approveMemory(id, reviewNotes)`, `rejectMemory(id, reviewNotes)`, `updateMemoryCandidate(input)`.

## Driving it with memora-verify

Preconditions:

- A healthy run launched with `--web`.
- At least two drafts exist, for example from [artifact ingestion](./artifact-ingestion.md) and from MCP `create_memory_candidate` ([agent proposals](./agent-proposals.md)).

- **Select.** Run `node $V web select --open / --click "Review Queue" --click "<draft title>" --expect-text "Selected draft <draft title>" --aria review-queue --screenshot review-queue`. The detail panel names the draft.
- **Edit.** Run `node $V web edit --open / --click "Review Queue" --click "<draft title>" --click "Edit candidate" --fill "title=<new title>" --click "Save draft" --expect-text "Draft candidate saved."`. Then list drafts through GraphQL: the draft has the new title and is still `draft`.
- **Reject.** Run `node $V web reject --open / --click "Review Queue" --click "<draft title>" --expect-text "Selected draft <draft title>" --click "Reject" --expect-text "Review action completed."`. `searchMemories` with `status: rejected` lists it.
- **Approve.** Same as reject with `--click "Approve"`. `searchMemories` with `status: approved` shows it with `reviewedBy: "verify-reviewer"`.
- **GraphQL.** Run `node $V graphql approve 'mutation A($id: ID!, $reviewNotes: String) { approveMemory(id: $id, reviewNotes: $reviewNotes) { id status reviewedBy reviewNotes } }' '{"id":"<memory-id>","reviewNotes":"Approved during verification."}'`. `status: "approved"`.
- **Proof.** `node $V web audit --open / --click "Audit / Traces" --expect-text "memory candidate approved" --expect-text "memory candidate rejected" --screenshot audit` shows the audit events with actor `verify-reviewer`.

## Gotchas

- The page reloads into the default view after every action; the success message is the only thing on screen that proves the post returned. Confirm the state through GraphQL.
- `--click "Approve"` matches the detail panel's button exactly; `Approve selected` in the header acts on whichever draft is selected, which is the first one after a reload.
- Without a click on a title, the first draft is selected. Always select by title when more than one draft exists.
- Approving does not index. Approved memory stays out of `retrieve_memory` until a chunking job runs (see [indexing and search](./indexing-and-search.md)).
- `Request changes` in the Memory Editor has no action behind it; do not use it as a review path.
