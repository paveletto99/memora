import cloudflare from "@cloudflare/oxlint-config";
import { defineConfig } from "oxlint";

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
  ],
  rules: {
    // Deferred to the Effect migration: Schema-derived types replace the Record<string, unknown>
    // payloads (job and audit metadata, GraphQL arguments, log and error contexts).
    "quality/no-unsafe-dictionary-type": "off",
    // Deferred to the Effect migration: Schema decoding replaces the remaining unchecked casts of
    // parsed JSON, SQLite rows, GraphQL results and MCP tool payloads. Enabled once those land.
    "typescript/no-unsafe-type-assertion": "off",
  },
});
