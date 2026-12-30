# TODOS

Known bugs, decisions waiting on the maintainer, and follow-up work. Delete an entry once it is done.

## Bugs

### Scans capped before filtering

These functions read a team's newest rows up to a fixed limit (a `*_SCAN_LIMIT` constant) and then filter them in code. Once a team has more rows than the limit, rows that pass the filter are dropped without any error.

`scripts/check-scan-limits.ts` runs in `pnpm lint` and stops new capped scans from being added. When you fix one of these, lower its count in the script's `BASELINE`.

To fix one, filter in the repository query and limit only the rows you return, the way `ListSkillsOptions.projectIds` does. The fixes in MCP and the API change which records callers get back, so confirm the intended behavior first.

| File | Function | What goes wrong once a team has more rows than the limit |
| --- | --- | --- |
| `apps/worker/src/worker.ts` | `findNextRunnableJob` | It picks the oldest of the newest 100 queued jobs (`listJobRuns` sorts by `queued_at DESC`), so older jobs starve while new ones keep arriving. A failed job that can still be retried is never retried if 100 newer jobs have failed. |
| `packages/mcp/src/tools.ts` | `getProjectMemoriesResource` | The project memories resource leaves out memories the caller may see. |
| `packages/mcp/src/tools.ts` | `listMemoryConflicts` | Conflicts are left out (two scans). |
| `packages/mcp/src/tools.ts` | `suggestSkillFromMemories` | Source memories are left out, and it can pick a skill version that already exists. |
| `packages/mcp/src/tools.ts` | `resolveSkillMemory` | Without skill storage, `get_skill_prompt` misses older prompt-pattern memories with that name. |
| `apps/api/src/services.ts` | `searchMemories` | The text-search fallback misses matches. |
| `apps/api/src/services.ts` | `createSkillVersion` | It can pick a version that already exists. |
| `apps/worker/src/worker.ts` | `generateSkillDraft` | It can miss the latest approved skill with that name or reuse a version. |
| `apps/worker/src/worker.ts` | `loadConflictDetectionMemories` | Older approved memories are never checked for conflicts. |
| `apps/worker/src/worker.ts` | `assertMemoryCanBeIndexed` | It indexes a memory that has been superseded. MCP retrieval still filters that memory out. |
| `apps/worker/src/worker.ts` | `findExistingSkillDraft`, `findExistingCandidateForArtifact` | It creates duplicate skill drafts and memory candidates. |

### Other bugs

- **MCP and Vite use the same default port.** `DEFAULT_PORT` in `packages/mcp/src/config.ts` is 5173, which is also Vite's dev-server default. The MCP server and the apps/web dev server collide unless one of them is given another port.
- **An empty project ID breaks the caller.** `resolveCaller` in `packages/mcp/src/config.ts` splits `MEMORA_MCP_PROJECT_IDS` on commas and keeps empty entries. Setting `MEMORA_MCP_PROJECT_IDS=""`, or leaving a trailing comma, gives the caller an empty project ID. `retrieve_memory`, and `get_skill_prompt` by name, then fail with a persistence error instead of a configuration error.
- **A reviewer can reject without giving a reason.** The reject forms in `ReviewQueue.svelte` and `ConflictReview.svelte` send the candidate's existing reviewer notes in a hidden input, and the `rejectMemory` action in `apps/web/src/routes/+page.server.ts` accepts an empty reason. If you make the reason a visible field, reset it when the selected candidate changes. Otherwise an uncontrolled textarea keeps the previous candidate's reason.
- **The `memories` table has no index.** Every memory list and the supersession lookup scan the whole table. Adding an index on `team_id`, plus a partial index on `supersedes_memory_id`, needs a migration.

## Decisions for the maintainer

- **Supersession rule.** MCP hides a memory if any memory of the team supersedes it, including draft and rejected memories. The worker refuses to index a memory only when an approved memory supersedes it. Pick one rule. The two sides are `listSupersededMemoryIds` in `packages/db/src/repositories/memoryRepository.ts` and `assertMemoryCanBeIndexed` in `apps/worker/src/worker.ts`. Only `createMemory` can set `supersedesMemoryId` today.
- **Two visibility fixes are merged; review them.** In `b4cecf2`, superseded memories no longer come back once a team has 1,000 newer memories. In `0b7bb89`, looking up a skill by name filters by the caller's projects in the query. Revert either one if you disagree.
- **A `list_skills` MCP tool.** Agents cannot discover the skills they may load. Adding a tool changes the MCP contract.
- **Stale branches.** All the work on `refactor/effect` and the six `effect/*` branches is already in main. The only commit they have that main lacks is `fd59ce7`, and main has that commit split into smaller ones. `backup/main-before-fd59ce7-split` keeps main's history from before the split. Delete these branches when you no longer need them.
- **CI is off** (`.github/__workflows/ci.no`). Checks run only when someone runs `pnpm lint` and `pnpm test`.
- **`scripts/verify/`** holds the end-to-end verification scripts from the deleted verify-memora skill. Keep them or delete them.
- **`.vscode/mcp.json`** is ignored by the `.vscode/` rule in `.gitignore`. Commit it if the team should share the MCP client config.
- **Outside this repository:** the global `logging-observability` skill in the maintainer's OpenCode config describes memora-mcp patterns that memora does not have (`logIssue`, a 4xx/5xx hierarchy). Fix it or remove it.
- **The ablation eval lives in `/tmp/opencode/ate/`.** That covers its harness, transcripts, judgments and scorecard, and the directory does not survive a reboot. Copy it somewhere if you want to rerun or audit the eval.

## Follow-up work

- Fix the capped scans listed above, and lower the baseline in `scripts/check-scan-limits.ts` after each fix.
- Give `scripts/*.ts` a tsconfig. No tsconfig includes them, so nothing type-checks them. Running `oxlint` on one of those files directly reports type errors that the full `oxlint` run does not.
