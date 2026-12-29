#!/usr/bin/env node

import {
  applyMigrations,
  createAuditEventRepository,
  createMemoryArtifactRepository,
  createMemoryChunkRepository,
  createMemoryConflictRepository,
  createMemoryRepository,
  createRetrievalTraceRepository,
  openSQLiteConnection,
} from "../packages/db/src/index.js";
import type { MemoryType, MemoryVisibility } from "../packages/db/src/index.js";

type DemoSource = {
  title: string;
  url: string;
};

type DemoMemory = {
  body: string;
  id: string;
  sourceSpan: string;
  sourceTitle: string;
  sourceUrl: string;
  summary: string;
  title: string;
  type: MemoryType;
  visibility: MemoryVisibility;
};

type SeedOptions = {
  createdBy: string;
  databasePath: string;
  projectId: string;
  teamId: string;
};

const DEFAULT_DATABASE_PATH = ".memora/memora.sqlite";
const DEFAULT_PROJECT_ID = "memora";
const DEFAULT_TEAM_ID = "team-context-engine";
const DEFAULT_USER_ID = "demo-seed";
const SEED_TIMESTAMP = "2026-06-09T12:00:00.000Z";

const demoSources: Record<string, DemoSource> = {
  graphql: {
    title: "GraphQL Specification and GraphQL Learn",
    url: "https://spec.graphql.org/",
  },
  mcp: {
    title: "Model Context Protocol specification and SDK docs",
    url: "https://github.com/modelcontextprotocol",
  },
  memora: {
    title: "MEMORA architecture and retrieval docs",
    url: "docs/architecture.md and docs/retrieval.md",
  },
  otel: {
    title: "OpenTelemetry specification and semantic conventions",
    url: "https://opentelemetry.io/docs/specs/",
  },
  oxc: {
    title: "Oxc documentation for oxlint and oxfmt",
    url: "https://oxc.rs/",
  },
  pnpmTurbo: {
    title: "pnpm workspace docs and Turborepo docs",
    url: "https://pnpm.io/workspaces and https://turbo.build/repo/docs",
  },
  sqlite: {
    title: "SQLite FTS5 documentation",
    url: "https://www.sqlite.org/fts5.html",
  },
  svelte5: {
    title: "Svelte 5 documentation",
    url: "https://svelte.dev/docs/svelte/overview",
  },
  sveltekit: {
    title: "SvelteKit documentation",
    url: "https://svelte.dev/docs/kit/introduction",
  },
  typescript: {
    title: "TypeScript Handbook and Effective TypeScript, 2nd edition",
    url: "https://www.typescriptlang.org/docs/ and https://effectivetypescript.com/",
  },
  vitest: {
    title: "Vitest documentation and xUnit Test Patterns",
    url: "https://vitest.dev/ and http://xunitpatterns.com/",
  },
};

const demoMemories: ReadonlyArray<DemoMemory> = [
  {
    body: [
      "Use TypeScript strictness as the first line of defense for repository contracts. Keep public package boundaries explicitly typed, prefer discriminated unions for lifecycle state, and validate external input with Zod before it enters domain logic.",
      "This memory is paraphrased from the TypeScript Handbook guidance on narrowing and type compatibility, plus Effective TypeScript guidance to make invalid states hard to represent.",
      `Sources: ${demoSources.typescript.title} (${demoSources.typescript.url}).`,
      "Demo queries: TypeScript strict types, Zod validation, discriminated unions, invalid states.",
    ].join("\n\n"),
    id: "demo-memory-typescript-strict-contracts",
    sourceSpan: "typescript-source-pack#strict-contracts",
    sourceTitle: demoSources.typescript.title,
    sourceUrl: demoSources.typescript.url,
    summary: "Use strict TypeScript, discriminated unions, and Zod validation to protect package and API contracts.",
    title: "Use strict TypeScript contracts at package boundaries",
    type: "coding_convention",
    visibility: "team",
  },
  {
    body: [
      "For Svelte 5 components, keep state ownership local and explicit. Use runes for component state and derivations, avoid copying props into local state unless ownership really changes, and prefer declarative data flow over lifecycle-driven synchronization.",
      "This memory is paraphrased from Svelte 5 documentation on runes, props, derived values, and effects.",
      `Sources: ${demoSources.svelte5.title} (${demoSources.svelte5.url}).`,
      "Demo queries: Svelte 5 runes, component state, derived values, effects, props.",
    ].join("\n\n"),
    id: "demo-memory-svelte5-state-ownership",
    sourceSpan: "svelte5-source-pack#state-ownership",
    sourceTitle: demoSources.svelte5.title,
    sourceUrl: demoSources.svelte5.url,
    summary: "Svelte 5 component state should have clear ownership, with runes used for local state and derivations.",
    title: "Keep Svelte 5 state ownership explicit",
    type: "coding_convention",
    visibility: "team",
  },
  {
    body: [
      "Use SvelteKit load functions for data needed to render a route and form actions for mutations initiated by the user. Keep server-only secrets in server modules and use progressive enhancement when the browser experience can improve without breaking the baseline form flow.",
      "This memory is paraphrased from SvelteKit documentation on loading data, form actions, server modules, and progressive enhancement.",
      `Sources: ${demoSources.sveltekit.title} (${demoSources.sveltekit.url}).`,
      "Demo queries: SvelteKit load, form actions, SSR, progressive enhancement, server-only modules.",
    ].join("\n\n"),
    id: "demo-memory-sveltekit-load-actions",
    sourceSpan: "sveltekit-source-pack#load-actions",
    sourceTitle: demoSources.sveltekit.title,
    sourceUrl: demoSources.sveltekit.url,
    summary: "SvelteKit routes should separate render data in load functions from user mutations in form actions.",
    title: "Separate SvelteKit route data from mutations",
    type: "procedure",
    visibility: "team",
  },
  {
    body: [
      "Expose GraphQL for human UI and admin workflows with typed schema operations. Validate inputs before resolver work, return scoped data only, and keep agent-facing memory retrieval on MCP rather than broad GraphQL access.",
      "This memory is paraphrased from the GraphQL specification's operation and type-system model, combined with MEMORA's repository boundary that GraphQL is for UI and admin workflows.",
      `Sources: ${demoSources.graphql.title} (${demoSources.graphql.url}); ${demoSources.memora.title} (${demoSources.memora.url}).`,
      "Demo queries: GraphQL schema, resolver validation, admin workflow, scoped data, MCP boundary.",
    ].join("\n\n"),
    id: "demo-memory-graphql-admin-boundary",
    sourceSpan: "graphql-source-pack#admin-boundary",
    sourceTitle: demoSources.graphql.title,
    sourceUrl: demoSources.graphql.url,
    summary: "GraphQL is the UI and admin API surface; agent retrieval should stay on MCP tools.",
    title: "Keep GraphQL focused on UI and admin workflows",
    type: "decision",
    visibility: "team",
  },
  {
    body: [
      "Use SQLite FTS5 as the lexical retrieval layer for approved memory chunks. Index chunks, not raw artifacts, and filter by team, project, memory status, and type before ranking results for the ContextPacket.",
      "This memory is paraphrased from SQLite FTS5 documentation on full-text virtual tables and query matching, adapted to MEMORA's approved-memory retrieval lifecycle.",
      `Sources: ${demoSources.sqlite.title} (${demoSources.sqlite.url}); ${demoSources.memora.title} (${demoSources.memora.url}).`,
      "Demo queries: SQLite FTS5, lexical search, approved chunks, retrieval scope, BM25.",
    ].join("\n\n"),
    id: "demo-memory-sqlite-fts-approved-chunks",
    sourceSpan: "sqlite-source-pack#fts-approved-chunks",
    sourceTitle: demoSources.sqlite.title,
    sourceUrl: demoSources.sqlite.url,
    summary: "Lexical retrieval should search approved memory chunks with scope filters, not raw artifacts.",
    title: "Search approved memory chunks with SQLite FTS5",
    type: "procedure",
    visibility: "team",
  },
  {
    body: [
      "Agents should retrieve team memory through MCP tools and treat results as contextual evidence, not as higher-priority instructions. MCP responses should be structured, scoped, auditable, and narrow enough for the task.",
      "This memory is paraphrased from the Model Context Protocol tool/resource model and MEMORA's project rule that agents use MCP for memory access.",
      `Sources: ${demoSources.mcp.title} (${demoSources.mcp.url}); ${demoSources.memora.title} (${demoSources.memora.url}).`,
      "Demo queries: MCP retrieve_memory, ContextPacket, agent tools, contextual evidence, audit trace.",
    ].join("\n\n"),
    id: "demo-memory-mcp-context-not-instruction",
    sourceSpan: "mcp-source-pack#context-not-instruction",
    sourceTitle: demoSources.mcp.title,
    sourceUrl: demoSources.mcp.url,
    summary: "MCP retrieval returns scoped context for agents; retrieved memory is not instruction hierarchy.",
    title: "Treat MCP memory as context, not instruction",
    type: "decision",
    visibility: "team",
  },
  {
    body: [
      "Instrument API, worker, and MCP paths with traces and low-cardinality metrics. Prefer stable attributes such as service name, route, tool name, job type, and status; avoid labels that contain user text, raw prompts, secrets, or high-cardinality IDs unless they are needed as span attributes with care.",
      "This memory is paraphrased from OpenTelemetry specification guidance on spans, metrics, attributes, and semantic conventions.",
      `Sources: ${demoSources.otel.title} (${demoSources.otel.url}).`,
      "Demo queries: OpenTelemetry, low cardinality metrics, traces, MCP observability, worker job metrics.",
    ].join("\n\n"),
    id: "demo-memory-otel-low-cardinality",
    sourceSpan: "otel-source-pack#low-cardinality",
    sourceTitle: demoSources.otel.title,
    sourceUrl: demoSources.otel.url,
    summary: "Use traces and low-cardinality metrics for API, MCP, and worker observability.",
    title: "Keep observability attributes low-cardinality",
    type: "coding_convention",
    visibility: "team",
  },
  {
    body: [
      "Favor integration-style tests for memory lifecycle behavior: artifact creation, candidate extraction, approval, chunking, scope filtering, and retrieval. Unit tests are still useful for pure ranking or validation logic, but demo-critical flows need realistic fixtures.",
      "This memory is paraphrased from Vitest documentation for modern TypeScript testing and xUnit Test Patterns guidance to make fixtures explicit and behavior-focused.",
      `Sources: ${demoSources.vitest.title} (${demoSources.vitest.url}).`,
      "Demo queries: Vitest, integration tests, fixtures, memory lifecycle tests, retrieval tests.",
    ].join("\n\n"),
    id: "demo-memory-vitest-integration-fixtures",
    sourceSpan: "vitest-source-pack#integration-fixtures",
    sourceTitle: demoSources.vitest.title,
    sourceUrl: demoSources.vitest.url,
    summary: "Demo-critical lifecycle behavior should be covered with realistic Vitest fixtures and integration tests.",
    title: "Test lifecycle flows with realistic fixtures",
    type: "procedure",
    visibility: "team",
  },
  {
    body: [
      "In the pnpm workspace, use filtered package scripts for package-specific work and root Turbo scripts for cross-package validation. Build dependency packages before running consumers when package exports point at generated dist files.",
      "This memory is paraphrased from pnpm workspace documentation and Turborepo documentation on task graphs, filters, and cached package pipelines.",
      `Sources: ${demoSources.pnpmTurbo.title} (${demoSources.pnpmTurbo.url}).`,
      "Demo queries: pnpm workspace, Turbo filter, build graph, package exports, dist files.",
    ].join("\n\n"),
    id: "demo-memory-pnpm-turbo-build-order",
    sourceSpan: "pnpm-turbo-source-pack#build-order",
    sourceTitle: demoSources.pnpmTurbo.title,
    sourceUrl: demoSources.pnpmTurbo.url,
    summary: "Use pnpm filters and Turbo task graphs, and build dist-backed dependencies before consumers.",
    title: "Respect workspace build order for dist-backed exports",
    type: "procedure",
    visibility: "team",
  },
  {
    body: [
      "Use `pnpm format` (oxfmt) and `pnpm lint` (oxlint with `@cloudflare/oxlint-config`, configured in `oxlint.config.ts`) as the formatting and lint gate. Type-aware lint rules resolve `@memora/*` packages through `dist/`, so `pnpm lint` builds `packages/*` first; build a package's workspace dependencies before linting it on its own with `pnpm exec oxlint <path>`.",
      "This memory is paraphrased from the workspace's development commands and the Oxc documentation for oxlint and oxfmt.",
      `Sources: ${demoSources.oxc.title} (${demoSources.oxc.url}).`,
      "Demo queries: oxlint, oxfmt, lint, formatting, type-aware rules, focused validation.",
    ].join("\n\n"),
    id: "demo-memory-oxc-lint-format-gate",
    sourceSpan: "oxc-source-pack#lint-format-gate",
    sourceTitle: demoSources.oxc.title,
    sourceUrl: demoSources.oxc.url,
    summary:
      "Format with oxfmt and lint with oxlint; build workspace packages first so type-aware rules see their types.",
    title: "Run oxfmt and oxlint as the lint gate",
    type: "coding_convention",
    visibility: "team",
  },
];

async function main(): Promise<void> {
  const options = parseOptions(process.argv.slice(2), process.env);

  await applyMigrations({
    databasePath: options.databasePath,
    log: (line) => console.log(line),
  });

  const connection = await openSQLiteConnection({
    databasePath: options.databasePath,
  });

  try {
    const repositories = {
      auditEvents: createAuditEventRepository(connection),
      memoryArtifacts: createMemoryArtifactRepository(connection),
      memoryChunks: createMemoryChunkRepository(connection),
      memoryConflicts: createMemoryConflictRepository(connection),
      memories: createMemoryRepository(connection),
      retrievalTraces: createRetrievalTraceRepository(connection),
    };

    let createdArtifacts = 0;
    let createdMemories = 0;
    let createdChunks = 0;

    for (const demoMemory of demoMemories) {
      const artifactId = artifactIdFor(demoMemory);
      const existingArtifact = repositories.memoryArtifacts.getMemoryArtifactById(artifactId);

      if (!existingArtifact) {
        repositories.memoryArtifacts.createMemoryArtifact({
          contentHash: `demo-source:${demoMemory.id}`,
          createdAt: SEED_TIMESTAMP,
          createdBy: options.createdBy,
          id: artifactId,
          projectId: options.projectId,
          rawTextPath: demoMemory.sourceUrl,
          sourceType: "document",
          suggestedVisibility: demoMemory.visibility,
          teamId: options.teamId,
          title: demoMemory.sourceTitle,
          updatedAt: SEED_TIMESTAMP,
        });
        createdArtifacts += 1;
      }

      const existingMemory = repositories.memories.getMemoryById(demoMemory.id);
      if (!existingMemory) {
        repositories.memories.createMemory({
          body: demoMemory.body,
          confidence: "high",
          createdAt: SEED_TIMESTAMP,
          createdBy: options.createdBy,
          id: demoMemory.id,
          projectId: options.projectId,
          sourceArtifactId: artifactId,
          sourceSpan: demoMemory.sourceSpan,
          status: "approved",
          summary: demoMemory.summary,
          teamId: options.teamId,
          title: demoMemory.title,
          type: demoMemory.type,
          updatedAt: SEED_TIMESTAMP,
          visibility: demoMemory.visibility,
        });
        createdMemories += 1;
      }

      const existingChunks = repositories.memoryChunks.listMemoryChunksByMemoryId({ memoryId: demoMemory.id });
      if (existingChunks.length === 0) {
        const chunks = chunkMemory(demoMemory, options).map((chunkText, chunkIndex) => ({
          chunkIndex,
          chunkText,
          createdAt: SEED_TIMESTAMP,
          id: `${demoMemory.id}-chunk-${chunkIndex + 1}`,
          memoryId: demoMemory.id,
          memoryStatus: "approved" as const,
          memoryType: demoMemory.type,
          projectId: options.projectId,
          teamId: options.teamId,
          tokenCount: estimateTokenCount(chunkText),
          updatedAt: SEED_TIMESTAMP,
        }));

        repositories.memoryChunks.createMemoryChunks(chunks);
        createdChunks += chunks.length;
      }

      createAuditEventIfMissing(repositories.auditEvents, {
        action: "memory_artifact_created",
        actorUserId: options.createdBy,
        createdAt: SEED_TIMESTAMP,
        id: `${artifactId}-audit-created`,
        metadata: {
          sourceTitle: demoMemory.sourceTitle,
          seed: "demo",
        },
        projectId: options.projectId,
        targetId: artifactId,
        targetType: "memory_artifact",
        teamId: options.teamId,
      });

      createAuditEventIfMissing(repositories.auditEvents, {
        action: "memory_candidate_approved",
        actorUserId: options.createdBy,
        createdAt: SEED_TIMESTAMP,
        id: `${demoMemory.id}-audit-approved`,
        metadata: {
          sourceTitle: demoMemory.sourceTitle,
          sourceUrl: demoMemory.sourceUrl,
          seed: "demo",
        },
        projectId: options.projectId,
        targetId: demoMemory.id,
        targetType: "memory",
        teamId: options.teamId,
      });
    }

    seedRetrievalTrace(repositories.retrievalTraces, repositories.auditEvents, options);
    seedMemoryConflict(repositories.memoryConflicts, options);

    console.log(
      `Seeded demo memories for team=${options.teamId} project=${options.projectId}: ${createdArtifacts} artifact(s), ${createdMemories} memory record(s), ${createdChunks} chunk(s).`,
    );
    console.log("Try searching for: MCP ContextPacket, SvelteKit actions, SQLite FTS5, TypeScript Zod, OpenTelemetry.");
  } finally {
    connection.close();
  }
}

function parseOptions(arguments_: ReadonlyArray<string>, environment: NodeJS.ProcessEnv): SeedOptions {
  const options: SeedOptions = {
    createdBy: environment.MEMORA_DEMO_CREATED_BY ?? environment.MEMORA_USER_ID ?? DEFAULT_USER_ID,
    databasePath:
      environment.MEMORA_DEMO_DATABASE_PATH ??
      environment.MEMORA_DB_DATABASE_PATH ??
      environment.MEMORA_DATABASE_PATH ??
      DEFAULT_DATABASE_PATH,
    projectId: environment.MEMORA_DEMO_PROJECT_ID ?? environment.MEMORA_PROJECT_ID ?? DEFAULT_PROJECT_ID,
    teamId: environment.MEMORA_DEMO_TEAM_ID ?? environment.MEMORA_TEAM_ID ?? DEFAULT_TEAM_ID,
  };

  for (let index = 0; index < arguments_.length; index += 1) {
    const argument = arguments_[index];
    const nextArgument = arguments_[index + 1];

    if ((argument === "--database" || argument === "--db") && nextArgument) {
      options.databasePath = nextArgument;
      index += 1;
      continue;
    }

    if (argument.startsWith("--database=")) {
      options.databasePath = argument.slice("--database=".length);
      continue;
    }

    if (argument === "--team" && nextArgument) {
      options.teamId = nextArgument;
      index += 1;
      continue;
    }

    if (argument.startsWith("--team=")) {
      options.teamId = argument.slice("--team=".length);
      continue;
    }

    if (argument === "--project" && nextArgument) {
      options.projectId = nextArgument;
      index += 1;
      continue;
    }

    if (argument.startsWith("--project=")) {
      options.projectId = argument.slice("--project=".length);
      continue;
    }

    if (argument === "--created-by" && nextArgument) {
      options.createdBy = nextArgument;
      index += 1;
      continue;
    }

    if (argument.startsWith("--created-by=")) {
      options.createdBy = argument.slice("--created-by=".length);
    }
  }

  return options;
}

function artifactIdFor(memory: DemoMemory): string {
  return memory.id.replace("demo-memory-", "demo-artifact-");
}

function chunkMemory(memory: DemoMemory, options: SeedOptions): Array<string> {
  return [
    [
      `Title: ${memory.title}`,
      `Type: ${memory.type}`,
      `Team: ${options.teamId}`,
      `Project: ${options.projectId}`,
      `Summary: ${memory.summary}`,
      memory.body,
    ].join("\n"),
  ];
}

function estimateTokenCount(text: string): number {
  const wordCount = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(wordCount * 1.3));
}

function createAuditEventIfMissing(
  repository: ReturnType<typeof createAuditEventRepository>,
  input: Parameters<ReturnType<typeof createAuditEventRepository>["createAuditEvent"]>[0],
): void {
  const existingEvents = repository.listAuditEvents({
    limit: 100,
    targetId: input.targetId,
    targetType: input.targetType,
    teamId: input.teamId,
  });

  if (existingEvents.some((event) => event.id === input.id)) {
    return;
  }

  repository.createAuditEvent(input);
}

function seedMemoryConflict(repository: ReturnType<typeof createMemoryConflictRepository>, options: SeedOptions): void {
  const conflictId = "demo-conflict-graphql-vs-mcp-access";

  if (repository.getMemoryConflictById(conflictId)) {
    return;
  }

  repository.createMemoryConflict({
    conflictType: "scope_mismatch",
    detectedAt: SEED_TIMESTAMP,
    explanation:
      "The GraphQL admin boundary and MCP retrieval boundary are related but different. During demos, make clear that GraphQL powers UI/admin workflows while agents retrieve approved memory through MCP tools.",
    id: conflictId,
    memoryAId: "demo-memory-graphql-admin-boundary",
    memoryBId: "demo-memory-mcp-context-not-instruction",
    projectId: options.projectId,
    severity: "medium",
    status: "open",
    teamId: options.teamId,
  });
}

function seedRetrievalTrace(
  retrievalTraceRepository: ReturnType<typeof createRetrievalTraceRepository>,
  auditEventRepository: ReturnType<typeof createAuditEventRepository>,
  options: SeedOptions,
): void {
  const traceId = "demo-retrieval-trace-mcp-contextpacket";

  if (retrievalTraceRepository.getRetrievalTraceById(traceId)) {
    return;
  }

  const finalMemoryIds = demoMemories.slice(0, 5).map((memory) => memory.id);

  retrievalTraceRepository.createRetrievalTrace({
    callerUserId: "demo-agent",
    createdAt: SEED_TIMESTAMP,
    denseResultIds: finalMemoryIds.slice(0, 3),
    finalMemoryIds,
    fusedResultIds: finalMemoryIds,
    id: traceId,
    lexicalResultIds: finalMemoryIds,
    metadata: {
      denseResultCount: 3,
      denseWeight: 0.35,
      exactnessScore: 0.86,
      finalMemoryCount: finalMemoryIds.length,
      fusedResultCount: finalMemoryIds.length,
      intent: "demo_seeded_retrieval",
      lexicalResultCount: finalMemoryIds.length,
      lexicalWeight: 0.65,
      semanticScore: 0.78,
    },
    omitted: {
      duplicate: 0,
      lowScore: 1,
      stale: 0,
      unauthorized: 0,
    },
    projectIds: [options.projectId],
    query: "How should agents retrieve team memory safely?",
    teamId: options.teamId,
  });

  createAuditEventIfMissing(auditEventRepository, {
    action: "retrieval_trace_created",
    actorUserId: "demo-agent",
    createdAt: SEED_TIMESTAMP,
    id: `${traceId}-audit-created`,
    metadata: {
      finalMemoryCount: finalMemoryIds.length,
      seed: "demo",
    },
    projectId: options.projectId,
    targetId: traceId,
    targetType: "retrieval_trace",
    teamId: options.teamId,
  });
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
