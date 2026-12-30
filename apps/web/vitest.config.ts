/// <reference types="vitest" />
import { sveltekit } from "@sveltejs/kit/vite";
import { defineConfig } from "vitest/config";

// The SvelteKit plugin resolves $lib, $app, and $env and compiles components, so tests can render a
// component with `render` from svelte/server as well as import server modules.
export default defineConfig({
  plugins: [sveltekit()],
  test: {
    include: ["src/**/*.test.ts"],
  },
});
