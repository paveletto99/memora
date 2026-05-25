/**
 * Telemetry and observability utilities.
 *
 * This module provides logging, error tracking, and instrumentation utilities
 * for monitoring and debugging MCP server operations.
 */

// Re-export logging utilities

// biome-ignore assist/source/organizeImports: ok
export {
  getLogger,
  logDebug,
  logError,
  logInfo,
  logIssue,
  logWarn,
  type LogIssueOptions,
} from "./logging";
