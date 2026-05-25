import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/**/*.ts", "logger/**/*.ts", "!src/**/*.test.ts", "!logger/**/*.test.ts"],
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
