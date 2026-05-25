import { defineConfig } from "tsdown";

export default defineConfig({
  entry: [
    "src/**/*.ts",
    "graphql/**/*.ts",
    "mcp/**/*.ts",
    "!src/**/*.test.ts",
    "!graphql/**/*.test.ts",
    "!mcp/**/*.test.ts",
  ],
  format: ["cjs", "esm"],
  dts: true,
  sourcemap: true,
  clean: true,
  external: [
    // Only mark test-only packages as external
  ],
  env: {
    npm_package_version: "{{version}}",
  },
});
