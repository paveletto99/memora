# memora verification map

This directory is the maintained source for verifying memora's user-facing behavior. Read this index before driving the stack, then use the matching feature file as the recipe. `V` below is `.agents/skills/verify-memora/scripts/memora-verify.mjs`.

## Baseline preconditions

- A run started with `node $V launch --web` (add `--seed` only where a recipe asks for the demo memories).
- `node $V doctor` exits 0 and reports `web UI serving live data`.
- The API caller is `verify-reviewer`, the MCP caller is `verify-agent`, both scoped to team `team-context-engine` and project `memora`.
- Never drive a stack this run did not launch, such as a developer's services on ports 4000, 5173, or 5174.

## Driving conventions

- Recipes build on each other in the order listed below; each states the state it needs.
- Use accessible names for the web console: navigation buttons, row title buttons, and action buttons by their visible text.
- Every web form action reloads the page into the default view. Click the view's navigation button again before asserting on it.
- One `web` invocation is one browser session. Put the navigation, action, and assertion for a step in the same invocation.
- Write artifact source files under `$(node $V path artifacts)/` and register them with a path relative to it.

## Proof and skip reporting

- Capture the action and the resulting state from a second surface (GraphQL, MCP, `sql`, or another web view).
- Web proof includes the transcript, page text or an ARIA snapshot, and a screenshot of the view.
- Worker proof includes the worker evidence (exit code, logs) plus the `jobRuns` status and the rows it wrote.
- Report an unreachable entry point with the command that failed and the unmet precondition. Do not count a different entry point as verifying it.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph describing the behavior, then exactly four H2 sections: `Sub-features`, `How to get to it (user POV)`, `Driving it with memora-verify` (starting with `Preconditions:`), and `Gotchas`.

## Features

- [Artifact ingestion](./artifact-ingestion.md): register a raw thread, queue extraction from GraphQL or the Artifact Viewer, run the worker, get a draft candidate.
- [Memory review](./memory-review.md): approve, reject, and edit drafts in the Review Queue and Memory Editor or through GraphQL.
- [Indexing and search](./indexing-and-search.md): queue chunking from GraphQL, Search, or the Artifact Viewer, run the worker, search approved memory.
- [Agent retrieval](./agent-retrieval.md): `retrieve_memory` ContextPackets, lifecycle and scope filtering, retrieval traces in GraphQL and the Audit / Traces view.
- [Agent proposals](./agent-proposals.md): `create_memory_candidate` drafts and read-only MCP lookups that never expose raw artifact text.

## Not yet mapped

These user-facing areas exist but have no recipe yet. Add one before claiming them verified: Conflict Review (`resolveConflict`, `dismissConflict`, MCP `list_memory_conflicts`), Skill Review (`approveSkill`, `rejectSkill`, `createSkillVersion`, `deprecateSkill`, MCP `suggest_skill_from_memories` and `get_skill_prompt`), `deprecateMemory`, MCP prompts and resource templates, the MCP stdio transport, and vector indexing (`includeVectorIndexing: true`).
