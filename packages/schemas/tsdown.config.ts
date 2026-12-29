import { defineConfig } from "tsdown";
import packageJson from "./package.json" with { type: "json" };

export default defineConfig({
  entry: [
    "src/**/*.ts",
    "graphql/**/*.ts",
    "mcp/**/*.ts",
    "!src/**/*.test.ts",
    "!graphql/**/*.test.ts",
    "!mcp/**/*.test.ts",
  ],
  format: ["esm"],
  fixedExtension: true,
  dts: true,
  sourcemap: true,
  clean: true,
  external: [
    // Only mark test-only packages as external
  ],
  env: {
    npm_package_version: packageJson.version,
  },
});
