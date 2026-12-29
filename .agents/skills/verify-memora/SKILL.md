---
name: verify-memora
description: Launch an isolated memora stack (GraphQL API, MCP HTTP server, worker CLI, SvelteKit web UI) on a fresh SQLite database, drive it the way reviewers and agents do, and keep evidence. Use to prove a change to ingestion, review, indexing, retrieval, MCP tools, or the web console works end to end, or to compare behavior before and after a refactor.
---

# Verify memora

`scripts/memora-verify.mjs` owns the whole lifecycle: it builds, migrates a fresh database, starts each service on a free port with its own logs, drives GraphQL, MCP, the worker, SQLite, and headless Chromium, and writes every step to an evidence directory that survives cleanup. It needs Node 26 (for `node:sqlite` and `WebSocket`), `pnpm install` done, `chromium` on `PATH` for web steps (or `MEMORA_VERIFY_CHROMIUM`), and `ss` for the doctor. `scripts/demo-journey.sh` also needs `jq`.

```bash
V=.agents/skills/verify-memora/scripts/memora-verify.mjs
node $V help
```

All commands act on the current run (`.memora/verify/current`). Pass `--run <id>` or set `MEMORA_VERIFY_RUN` to address another.

## Launch

```bash
node $V launch --web          # add --seed for the demo memories, --no-build to reuse dist/
```

Launch builds `@memora/{db,api,worker,mcp}` through turbo, migrates `.memora/verify/<run-id>/state/memora.sqlite` with the db CLI, starts `node apps/api/dist/index.mjs`, `node packages/mcp/dist/cli.mjs --transport=http`, and (with `--web`) `vite dev --strictPort` for `@memora/web`, then waits until each is usable:

- API: `/health` is 200 and `{ __typename }` answers `Query`.
- MCP: `/health` is 200 and an MCP session initializes and answers `ping`. The HTTP server accepts one session per process, so launch opens it once and stores it in `run.json`; every later `mcp` command reuses it.
- Web: `/` renders the `Workspace navigation` landmark from live API data. The web UI silently falls back to bundled sample data when the API is unreachable, so a page that contains the sample artifact `art-worker-test-session` counts as not ready.

It prints the run ID, base URLs, and paths as JSON and exits 0. On failure it stops what it started, marks the run `failed`, and points at `state/logs/`. Run `cleanup` after reading them.

Isolation: ports are chosen free per run (override with `MEMORA_VERIFY_API_PORT`, `MEMORA_VERIFY_MCP_PORT`, `MEMORA_VERIFY_WEB_PORT`), each run has its own database and artifact root, and telemetry export is disabled (`OTEL_SDK_DISABLED=true`, empty OTLP endpoints so the repo `.env` cannot point runs at a developer's collector). Two runs can coexist. Never drive the developer's own stack on 4000/5173/5174.

Callers are fixed per surface: the API acts as `verify-reviewer`, MCP as `verify-agent`, both scoped to team `team-context-engine` and project `memora`.

## Doctor

```bash
node $V doctor
```

Read-only. Exits 1 and lists the failing checks when the run is not worth driving: run status, build inputs (`apps/`, `packages/`, `scripts/`, lockfile) unchanged since launch, all migrations applied, each recorded PID alive, each port held by this run's process group, API and MCP usable, web UI serving live data. Run it first whenever a step behaves oddly. If the build check fails, clean up and relaunch.

## Drive

Each driving command takes a `<label>` that names its evidence file.

```bash
node $V graphql <label> '<query>' '<variables-json>' [--allow-errors]
node $V mcp <label> <json-rpc-method> '<params-json>' [--allow-errors]
node $V worker <label> <job-id>
node $V worker <label> --limit <n>
node $V sql <label> "SELECT ..."                 # read-only connection
node $V web <label> --open / --click "Review Queue" --expect-text "..." --screenshot <name>
node $V path <db|artifacts|evidence|run|api|mcp|web>
```

- `graphql` and `mcp` print the response body and exit 1 on GraphQL `errors`, JSON-RPC errors, or tool results with `isError: true` unless `--allow-errors` is passed (use it for expected rejections, then assert on the body).
- `worker` runs the worker CLI once against the run's database with `MEMORA_WORKER_ARTIFACT_ROOT` set to `path artifacts`. Relative `rawTextPath` values resolve there, so write artifact files under `$(node $V path artifacts)/` before registering them.
- `sql` opens the database read-only with `node:sqlite`, which lacks the sqlite-vec extension: `memory_chunk_vectors` (a `vec0` table) fails with `no such module: vec0`.
- `web` launches a fresh headless Chromium per invocation and runs its steps in order; state does not carry over between invocations. Steps: `--open <path>`, `--click <accessible name>` (exact match on visible buttons, links, and tabs, then prefix match; the result reports `matches` so ambiguity is visible), `--fill <label>=<value>` (matches `aria-label`, placeholder, `name`, or label text by prefix), `--expect-text <text>` (waits up to 15 s), `--expect-no-text <text>`, `--text <name>`, `--aria <name>`, `--screenshot <name>`. Text assertions are case-insensitive with collapsed whitespace because CSS uppercases labels. A failed step stops the sequence, captures `<label>-failure.png`, and exits 1.

The web console is a single page: views are buttons in the `Workspace navigation` landmark (`Review Queue`, `Artifact Viewer`, `Memory Editor`, `Search`, `Conflict Review`, `Skill Review`, `Worker Jobs`, `Audit / Traces`). Actions are plain HTML form posts, so every action reloads the page into the default view and shows `Review action completed.` (or `Draft candidate saved.` from the Memory Editor). Navigate back to the view before asserting on it.

Feature recipes with exact commands live in [`features/`](features/README.md). The full DEMO.md journey, scripted with assertions, runs in about a minute:

```bash
node $V launch --web && .agents/skills/verify-memora/scripts/demo-journey.sh
```

It prints one `ok:` line per expectation and stops with `FAIL during step: ...` on the first broken one.

## Evidence

Everything goes to `.memora/verify/<run-id>/evidence/` (gitignored), numbered in execution order: `NNN-<label>.json` with the request, response, and status for GraphQL, MCP, worker (command, exit code, stdout, stderr), and SQL (statement and rows); web transcripts; `.txt` page text; `.aria.txt` accessibility snapshots; `.png` screenshots. `steps.log` lists every step with a timestamp, and `cleanup` copies service logs into `evidence/logs/`.

Proof standards:

- Drive the surface a user or agent actually uses: GraphQL for reviewers' tools, MCP tools for agents, the web console for reviewers, the worker CLI for jobs. Do not call repositories or internal functions directly.
- Capture the action and the resulting state from a second view: a web approval is proven by GraphQL `searchMemories` showing `approved` and `reviewedBy`, a worker run by `jobRuns` status and the rows it wrote (`sql`), an MCP proposal by the draft appearing in the Review Queue.
- Check the invariants a change could break: drafts and rejected memories absent from `retrieve_memory`, scope violations rejected with `UnauthorizedError`, retrieval traces written for MCP retrievals.
- For a refactor, run the same journey before and after and compare the evidence, not just the exit codes:

```bash
node $V compare <baseline-run-id>   # current run, or --run <id>; works after cleanup
```

`compare` normalizes both runs' `.json` and `.txt` evidence (timestamps, displayed times, ports, run IDs, JSON-RPC IDs, dotenv tips, and the checkout each run's paths point into, so a baseline recorded in another worktree compares cleanly), numbers UUIDs by first appearance so the same entity gets the same placeholder in both runs, and runs `diff -ru`. It exits 0 when the evidence matches and 1 with the diff otherwise; the diff is saved as `evidence/compare-<baseline-run-id>.diff` and the normalized copies under `<run-id>/compare-<baseline-run-id>/`. Screenshots are not compared. Expect a diff whenever the journey script itself changed, because evidence numbering follows its steps.

## Cleanup

```bash
node $V cleanup
```

Sends SIGTERM (then SIGKILL after 5 s) to the process groups recorded in `run.json` only, never by name. It copies logs into `evidence/logs/`, deletes `state/` (database, artifacts, browser profiles), marks the run `cleaned`, and prints the surviving evidence. Run it after every launch, including failed ones. Delete old run directories under `.memora/verify/` by hand when their evidence is no longer needed.

## Helpers

- `scripts/memora-verify.mjs`: the harness above. Dependency-free Node ESM; formatted and linted with the repo's oxfmt and oxlint.
- `scripts/demo-journey.sh`: the DEMO.md journey across all four surfaces. Run it after `launch --web`.
