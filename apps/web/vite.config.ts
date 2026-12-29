import { sveltekit } from "@sveltejs/kit/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [tailwindcss(), sveltekit()],
  ssr: {
    // Load @memora/core from node_modules at runtime instead of bundling it: @memora/core/runtime
    // imports the OpenTelemetry SDK, whose CommonJS dependencies fail to bundle.
    external: ["@memora/core"],
  },
});
