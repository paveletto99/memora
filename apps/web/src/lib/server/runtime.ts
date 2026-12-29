import { env } from "$env/dynamic/private";
import { webConfigLayer } from "$lib/server/config";
import { logTapeLoggerLayer } from "@memora/core/runtime";
import { Layer, ManagedRuntime } from "effect";

// Runs the server's effects with Effect logs routed to the LogTape sinks that initializeWebLogger
// configures. The layer is built on first use; SvelteKit has populated $env/dynamic/private by then.
export const webRuntime = ManagedRuntime.make(
  Layer.mergeAll(
    logTapeLoggerLayer,
    Layer.suspend(() => webConfigLayer(env)),
  ),
);
