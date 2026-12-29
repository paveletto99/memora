// Browser-safe entry point (`@memora/core/domain`): vocabularies, record types, errors, and lifecycle
// rules. Nothing reachable from here may import Node built-ins, OpenTelemetry, or LogTape.
export * from "./errors.js";
export * from "./lifecycle.js";
export * from "./types.js";
export * from "./vocabulary.js";
