# Effect in memora

memora uses [Effect](https://effect.website) 4.2.2 for the code that benefits from typed errors, managed resources, configuration, and tracing: entry points, services that own resources, and the boundaries between them. Pure functions stay plain TypeScript.

The general Effect v4 guidance lives in the shared `effect` skill. This document records memora's decisions and the 4.2.2 API names that differ from older examples.

## What uses Effect

| Area | Uses Effect for | Stays plain |
| --- | --- | --- |
| `packages/core` | Shared vocabularies (`Schema.Literals`), tagged errors, lifecycle checks, entry-point runner, observability layer | Record types, LogTape helpers for non-Effect code |
| `packages/db` | Connection lifecycle, repositories as a service, persistence errors, migrations, the db CLI | SQL text, row mapping |
| `packages/retrieval` | Search orchestration and the embedding provider as services | Ranking, fusion, reranking, tokenizing, query analysis |
| `packages/context` | Nothing | ContextPacket building and packing are pure functions |
| `packages/schemas` | Nothing | zod schemas for GraphQL and MCP inputs; enums derive from `@memora/core/domain` |
| `apps/api`, `packages/mcp`, `apps/worker` | Config, `runMain` entry points, services, typed errors mapped to the transport | Transport wiring that a framework owns |
| `apps/web` | Server-side configuration and the GraphQL client with response decoding | Svelte components, sample data |

Convert code when Effect removes a real problem: an untyped failure, an unmanaged resource, a `process.env` read, an unchecked cast, or missing tracing. Do not wrap pure functions in `Effect.sync` to make them look converted.

## Core modules

- `@memora/core/domain` is browser-safe: vocabularies such as `MemoryStatus` (`Schema.Literals` plus the literal array `MEMORY_STATUSES`), record types, the tagged errors, and lifecycle checks. Import vocabularies from here instead of redeclaring unions. Keep array order stable; GraphQL enums and MCP JSON schemas are generated from it and snapshotted.
- `@memora/core/runtime` is Node-only: `runMain`, `logFailures`, `observabilityLayer`, the LogTape logger bridge, and `withLogCategory`.
- `@memora/core` re-exports the domain module plus the LogTape helpers and the OpenTelemetry tracing and metric helpers (`observeMcpOperation`, `observeMcpTool`, `recordHttpResponseMetric`, `recordWorkerJobMetric`). Those helpers use only the OpenTelemetry API. `@memora/core/telemetry` builds the NodeSDK; only `observabilityLayer` should load it.

## Errors

The six expected failures are `Schema.TaggedError` classes in `@memora/core/domain`: `ValidationError`, `UnauthorizedError`, `NotFoundError`, `InvalidStateError`, `ConflictError`, `InternalError`, each with a `message`. Their tags are the public error codes: GraphQL returns `extensions.code: <tag>` and MCP tool errors read `<tag>: <message>`. Keep messages identical when moving a check to Effect; tests and clients match on them.

- Fail with `yield* new NotFoundError({ message })` inside `Effect.gen`, or `Effect.fail(...)`.
- The classes extend `Error`, so code that is not converted yet may `throw` them; this replaces the per-surface `MemoraGraphqlServiceError`, `MemoraMcpError`, and `MemoraWorkerError` classes as surfaces migrate.
- Infrastructure failures get package-specific tagged errors with an `operation` label and `cause: Schema.Defect()` (for example `PersistenceError` in `@memora/db`). Map them to `InternalError` at the transport, without leaking SQL or file paths in the message unless the old behavior did. The transports have always reported a repository's thrown `Error` by its own message, so they handle a `PersistenceError` exactly as its `cause` used to be handled.
- Recognize errors with `_tag` checks (`Predicate.isTagged`, `isMemoraError`, `Effect.catchTag`), not `instanceof`: tags still match when two copies of a package are loaded. The lint config rejects `instanceof` except against classes whose names end in `Error` or `Exception`.

## Services and layers

- Define services with `Context.Service`: `class Repositories extends Context.Service<Repositories, RepositoriesShape>()("@memora/db/Repositories") {}`. Use named classes; memora does not use the module-namespace self-export style.
- Build implementations with `Layer.effect(Service, Effect.gen(function* () { ...; return Service.of({ ... }) }))`. In 4.x `Layer.effect` accepts scoped effects; there is no `Layer.scoped`.
- Write service methods with `Effect.fn("Service.method")(function* (...) { ... })`; the name becomes the span name.
- Acquire resources with `Effect.acquireRelease(acquire, release)` inside the layer so closing the runtime closes them.
- Provide test implementations with `Layer.succeed(Service, Service.of({ ... }))` or a test layer over an in-memory SQLite database. `toEffectRepositories(subset)` from `@memora/db` wraps repository objects a caller already holds, such as test doubles, the way `Repositories.layer` wraps the ones it creates.

## Configuration

- Read `MEMORA_*` variables through `Config` in each entry point's config module, never with `process.env` in application logic. Keep every existing variable name and its precedence, for example `Config.String("MEMORA_API_DATABASE_PATH").pipe(Config.orElse(() => Config.String("MEMORA_DATABASE_PATH")))`.
- 4.2.2 names are capitalized: `Config.String`, `Config.NonEmptyString`, `Config.Int`, `Config.Port`, `Config.Boolean`, `Config.Literals`, `Config.Array(schema, name)` (comma-separated by default), `Config.Redacted`. Combine with `Config.all`, `Config.option`, `Config.withDefault`, `Config.orElse`.
- Old code treated empty strings as unset (`value || fallback`, `if (value)`). Preserve that where it mattered.
- `Config.Boolean` accepts `true/false/yes/no/on/off/1/0/y/n` and fails on anything else. Flags that previously compared `=== "false"` or `=== "true"` keep that exact meaning unless the change is deliberate and documented.
- `dotenv` still loads `.env` files at the top of entry modules (current directory first, then the repo root, never overriding existing variables); `Config` reads the resulting environment.
- The OpenTelemetry SDK reads the standard `OTEL_*` variables itself; those stay in `@memora/core`'s telemetry adapter.

## Entry points and runtimes

- CLIs and servers run with `runMain(program)` from `@memora/core/runtime`. It interrupts the program on SIGINT/SIGTERM so finalizers run, then raises the signal again so the process ends terminated by it (a second signal skips the wait), and exits non-zero when the program fails. Effect's own failure report is disabled because it writes to stdout, which the MCP stdio transport reserves for JSON-RPC; wrap programs in `logFailures` inside the observability layer instead. It logs the failure's message at error level with the cause in the record. `runMain` prints any failure `logFailures` did not log (for example, one raised while building the observability layer) on stderr.
- Provide `observabilityLayer({ serviceName, serviceVersion, telemetryEnabled })` outermost. It configures LogTape, routes Effect logs through it, and when telemetry is enabled starts the NodeSDK and backs Effect spans with OpenTelemetry spans (`@effect/opentelemetry/OtelTracer`). Release flushes both. The SDK is imported only when telemetry is enabled, so keep entry points from importing `@memora/core/telemetry` statically.
- Framework callbacks that must return Promises (graphql-js resolvers, MCP SDK handlers, SvelteKit `load` and actions, Node `http` handlers) run effects through one `ManagedRuntime` built from the app layer when the server starts and disposed when it closes. Convert the exit to the transport's error shape in one place per surface.
- Keep exported Promise-returning functions that tests and other packages call (`createMemoraGraphqlServer`, `createMcpServer`, `applyMigrations`, ...) as thin facades over the Effect implementation until no caller needs them, then delete them.

## Logging and tracing

- In Effect code use `Effect.logInfo` and friends with `withLogCategory("worker.entrypoint")` (logs go to the LogTape category `memora.worker.entrypoint`) and `Effect.annotateLogs` for structured fields. LogTape's `LOG_LEVEL` is the only level filter.
- Code outside Effect keeps using `getLogger` from `@memora/core/logger`.
- Spans come from `Effect.fn` names and `Effect.withSpan`. Keep the existing MCP metrics and span attributes from `@memora/core` until the MCP surface replaces them.

## SQLite

`better-sqlite3` is synchronous and loads the sqlite-vec extension, so `@memora/db` keeps its own connection wrapper. Effect code calls it through `Effect.try` and maps failures to `PersistenceError`; transactions stay synchronous inside one `Effect.try`. `@effect/sql-sqlite-node` is a possible later step if extension loading and the repository surface allow it.

## Boundaries and schemas

- zod stays the validation library for GraphQL and MCP inputs because the MCP SDK derives agent-visible JSON schemas from it (`packages/mcp/src/__snapshots__/mcp-contract.json`). Derive enum values from `@memora/core/domain` arrays.
- Use Effect `Schema` to decode untrusted data that is not an MCP or GraphQL input: SQLite rows whose text columns hold enums or JSON, GraphQL responses in the web app, environment values.
- Narrow with schemas or predicates instead of `as` casts; lint rejects unsafe assertions (`typescript/no-unsafe-type-assertion`). Where TypeScript cannot express a fact, such as an untyped `require()` or an object built from runtime entries, keep the assertion and suppress the rule on that line with the reason: `// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- <reason>`.

## Tests

- Test Effect code with `@effect/vitest`: `it.effect(...)`, `Effect.flip` to assert typed failures, layers for dependencies, `TestClock` instead of sleeping.
- Test files are type-checked: every package's tsconfig includes them, so `tsgo` and `pnpm lint` enforce `expectTypeOf` assertions. Vitest itself does not type-check.
- Keep the contract tests (GraphQL schema and MCP tool snapshots) passing unchanged; a snapshot diff means the public contract changed.
- Prove end-to-end behavior with the `verify-memora` skill (`.agents/skills/verify-memora/`), comparing the DEMO journey before and after a change.

## Lint constraints that shape Effect code

- No namespace imports (`import * as X`): use `import { Effect, Layer } from "effect"` and named imports from subpaths such as `@effect/opentelemetry/OtelTracer`. Do not import the `@effect/opentelemetry` index; it loads modules that need OpenTelemetry SDK 3.x.
- No `instanceof` (except against `*Error`/`*Exception` classes); no non-null assertions; no unsafe `any` flows. Type-aware rules run against `dist/`, so build `packages/*` before linting (`pnpm lint` does this).
