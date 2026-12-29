import { defineConfig } from "tsdown";
import packageJson from "./package.json" with { type: "json" };

export default defineConfig({
  entry: ["src/**/*.ts", "logger/**/*.ts", "!src/**/*.test.ts", "!logger/**/*.test.ts"],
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
