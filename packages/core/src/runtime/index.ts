// Node-only Effect runtime support (`@memora/core/runtime`): the entry-point runner and the
// observability layer that routes Effect logs and spans into LogTape and OpenTelemetry.
export { LOG_CATEGORY, logTapeLogger, logTapeLoggerLayer, withLogCategory } from "./logging.js";
export { observabilityLayer } from "./observability.js";
export type { ObservabilityOptions } from "./observability.js";
export { logFailures, runMain } from "./runMain.js";
