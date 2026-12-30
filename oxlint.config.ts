import cloudflare from "@cloudflare/oxlint-config";
import { defineConfig } from "oxlint";
import type { OxlintOverride } from "oxlint";

// The workspace packages each package may import: the layering of the repository. Adding an edge is
// an architecture decision, made here and in the package's dependencies together.
const ALLOWED_WORKSPACE_IMPORTS = {
  "apps/api": ["core", "db", "retrieval", "schemas"],
  "apps/web": ["core"],
  "apps/worker": ["core", "db", "retrieval"],
  "packages/context": ["core", "retrieval"],
  "packages/core": [],
  "packages/db": ["core"],
  "packages/mcp": ["context", "core", "db", "retrieval", "schemas"],
  "packages/retrieval": ["core"],
  "packages/schemas": ["core"],
} as const satisfies Record<string, ReadonlyArray<string>>;

type RestrictedPattern = { group: Array<string>; message: string };
type RestrictedPath = { message: string; name: string };
type NoRestrictedImports = NonNullable<OxlintOverride["rules"]>["no-restricted-imports"];
type NoRestrictedProperties = NonNullable<OxlintOverride["rules"]>["no-restricted-properties"];

const SQLITE_DRIVERS: Array<RestrictedPath> = ["better-sqlite3", "sqlite-vec", "node:sqlite"].map((name) => ({
  message: "Only packages/db talks to SQLite; call its repositories instead.",
  name,
}));

const TELEMETRY_SDK: RestrictedPath = {
  message: "Only observabilityLayer in @memora/core/runtime may load the OpenTelemetry NodeSDK.",
  name: "@memora/core/telemetry",
};

const EFFECT_OPENTELEMETRY_INDEX: RestrictedPath = {
  message:
    "Import a subpath such as @effect/opentelemetry/OtelTracer: the index loads modules that need OpenTelemetry SDK 3.x.",
  name: "@effect/opentelemetry",
};

const SIBLING_SOURCES: RestrictedPattern = {
  group: ["**/apps/**", "**/packages/**"],
  message: "Import another workspace package by its name, not through a relative path into its sources.",
};

const NODE_BUILTINS = [
  "node:*",
  "buffer",
  "child_process",
  "crypto",
  "events",
  "fs",
  "fs/*",
  "http",
  "https",
  "net",
  "os",
  "path",
  "process",
  "stream",
  "url",
  "util",
  "worker_threads",
];

function workspaceImports(allowed: ReadonlyArray<string>, owner: string): RestrictedPattern {
  return {
    group: ["@memora/**", ...allowed.flatMap((name) => [`!@memora/${name}`, `!@memora/${name}/**`])],
    message: `${owner} may import only ${allowed.length > 0 ? allowed.map((name) => `@memora/${name}`).join(", ") : "no other workspace package"}.`,
  };
}

function restrictImports(patterns: Array<RestrictedPattern>, paths: Array<RestrictedPath>): NoRestrictedImports {
  return ["error", { paths, patterns }];
}

// Inside @memora/core the SDK is imported dynamically by observabilityLayer, so telemetry off costs
// nothing at startup; a static import anywhere would load it eagerly.
const STATIC_TELEMETRY_IMPORT: RestrictedPattern = { group: ["**/telemetry.js"], message: TELEMETRY_SDK.message };

const boundaryOverrides: Array<OxlintOverride> = Object.entries(ALLOWED_WORKSPACE_IMPORTS).map(([root, allowed]) => ({
  files: [`${root}/**/*.{ts,svelte}`],
  rules: {
    "no-restricted-imports": restrictImports(
      [
        workspaceImports(allowed, root),
        SIBLING_SOURCES,
        ...(root === "packages/core" ? [STATIC_TELEMETRY_IMPORT] : []),
      ],
      root === "packages/db"
        ? [TELEMETRY_SDK, EFFECT_OPENTELEMETRY_INDEX]
        : [...SQLITE_DRIVERS, TELEMETRY_SDK, EFFECT_OPENTELEMETRY_INDEX],
    ),
  },
}));

// Application source, where configuration comes from `Config` in each config module and logs from
// LogTape or Effect, never from `process.env` or `console` directly.
const APPLICATION_SOURCES = ["apps/*/src/**/*.{ts,svelte}", "packages/*/src/**/*.ts", "packages/core/logger/**/*.ts"];

// Repository methods that make review decisions (approve, reject, deprecate, edit, or publish), and
// `createMemory`, which writes memory in any status.
const REVIEW_DECISION_METHODS = [
  "approveSkillVersion",
  "createMemory",
  "updateMemoryCandidate",
  "updateMemoryConflictStatus",
  "updateMemoryStatus",
  "updateSkillStatus",
];

// Repository methods that write the retrieval indexes.
const INDEXING_METHODS = ["createMemoryChunks", "deleteMemoryChunkVectorsByChunkIds", "upsertMemoryChunkVectors"];

function restrictMethods(methods: ReadonlyArray<string>, message: string): NoRestrictedProperties {
  return ["error", ...methods.map((property) => ({ message, property }))];
}

export default defineConfig({
  extends: [cloudflare],
  env: cloudflare.env,
  ignorePatterns: cloudflare.ignorePatterns,
  overrides: [
    {
      // Svelte 5 runes are compiler-provided globals in component scripts.
      files: ["**/*.svelte"],
      globals: {
        $bindable: "readonly",
        $derived: "readonly",
        $effect: "readonly",
        $host: "readonly",
        $inspect: "readonly",
        $props: "readonly",
        $state: "readonly",
      },
    },
    ...boundaryOverrides,
    {
      // Code that reaches the browser: components, client routes, and $lib modules outside server/.
      files: [
        "apps/web/src/lib/*.ts",
        "apps/web/src/lib/components/**",
        "apps/web/src/routes/**/*.svelte",
        "apps/web/src/routes/**/+layout.ts",
        "apps/web/src/routes/**/+page.ts",
      ],
      rules: {
        "no-restricted-imports": restrictImports(
          [workspaceImports(["core/domain"], "Browser code in apps/web"), SIBLING_SOURCES],
          [...SQLITE_DRIVERS, TELEMETRY_SDK, EFFECT_OPENTELEMETRY_INDEX],
        ),
      },
    },
    {
      // `@memora/core/domain` is browser-safe: nothing reachable from it may load Node, OpenTelemetry,
      // LogTape, or the Node-only modules of @memora/core.
      files: [
        "packages/core/src/domain.ts",
        "packages/core/src/errors.ts",
        "packages/core/src/lifecycle.ts",
        "packages/core/src/types.ts",
        "packages/core/src/vocabulary.ts",
      ],
      rules: {
        "no-restricted-imports": restrictImports(
          [
            workspaceImports([], "@memora/core/domain"),
            SIBLING_SOURCES,
            {
              group: [...NODE_BUILTINS, "@opentelemetry/*", "@logtape/*"],
              message: "@memora/core/domain must stay browser-safe.",
            },
            {
              group: ["./index.js", "./instrumentation.js", "./runtime/*", "./telemetry.js", "../logger/*"],
              message: "@memora/core/domain must not reach Node-only modules of @memora/core.",
            },
          ],
          [...SQLITE_DRIVERS, TELEMETRY_SDK, EFFECT_OPENTELEMETRY_INDEX],
        ),
      },
    },
    {
      files: APPLICATION_SOURCES,
      plugins: ["node"],
      rules: {
        "no-console": "error",
        // tsdown replaces `process.env.npm_package_version` with the package version at build time.
        "node/no-process-env": ["error", { allowedVariables: ["npm_package_version"] }],
      },
    },
    {
      // The modules that own environment variables: each entry point's config module and the
      // OpenTelemetry adapters, which read the standard OTEL_* variables themselves.
      files: [
        "**/*.test.ts",
        "apps/api/src/config.ts",
        "apps/web/src/lib/server/config.ts",
        "apps/worker/src/config.ts",
        "packages/core/logger/logging.ts",
        "packages/core/src/telemetry.ts",
        "packages/mcp/src/config.ts",
      ],
      plugins: ["node"],
      rules: {
        "node/no-process-env": "off",
      },
    },
    {
      // Agents only read memory and propose drafts through MCP. Review decisions belong to people in
      // the GraphQL API, and indexing to the worker, so MCP code may not call the repository methods
      // that make them.
      files: ["packages/mcp/src/**/*.ts"],
      rules: {
        "no-restricted-properties": restrictMethods(
          [...REVIEW_DECISION_METHODS, ...INDEXING_METHODS],
          "MCP creates drafts and reads; review decisions happen in the GraphQL API and indexing in the worker.",
        ),
      },
    },
    {
      files: ["apps/worker/src/**/*.ts"],
      rules: {
        "no-restricted-properties": restrictMethods(
          REVIEW_DECISION_METHODS,
          "Workers create drafts and index approved memory; review decisions happen in the GraphQL API.",
        ),
      },
    },
    {
      files: ["**/*.test.ts"],
      rules: {
        "no-console": "off",
        "no-restricted-properties": "off",
      },
    },
  ],
});
