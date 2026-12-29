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
    // Temporarily off while adopting the preset; each rule is enabled or justified in its own commit.
    "@nkzw/no-instanceof": "off",
    "import/consistent-type-specifier-style": "off",
    "no-unused-vars": "off",
    "no-useless-assignment": "off",
    "preserve-caught-error": "off",
    "quality/no-array-filter-map": "off",
    "quality/no-chained-type-assertions": "off",
    "quality/no-conditional-empty-object-spread": "off",
    "quality/no-unknown-returns": "off",
    "quality/no-unsafe-dictionary-type": "off",
    "typescript/array-type": "off",
    "typescript/consistent-type-imports": "off",
    "typescript/no-empty-object-type": "off",
    "typescript/no-misused-promises": "off",
    "typescript/no-non-null-assertion": "off",
    "typescript/no-unnecessary-type-assertion": "off",
    "typescript/no-unsafe-assignment": "off",
    "typescript/no-unsafe-return": "off",
    "typescript/no-unsafe-type-assertion": "off",
    "typescript/use-unknown-in-catch-callback-variable": "off",
    "unicorn/no-useless-spread": "off",
    "unicorn/numeric-separators-style": "off",
    "unicorn/prefer-import-meta-properties": "off",
    "unicorn/prefer-optional-catch-binding": "off",
    "unicorn/prefer-string-replace-all": "off",
  },
});
