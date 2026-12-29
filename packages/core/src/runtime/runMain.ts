import { Effect, Runtime } from "effect";

// Same behavior as NodeRuntime.runMain in @effect/platform-node-shared 4.2.2, kept here to avoid
// that package's redis peer and websocket dependencies. SIGINT and SIGTERM interrupt the main fiber
// so finalizers run (HTTP servers close, SQLite connections close, telemetry flushes) before the
// process exits with the teardown's exit code.
const runNodeMain = Runtime.makeRunMain(({ fiber, teardown }) => {
  let receivedSignal = false;
  const onSignal = (): void => {
    receivedSignal = true;
    fiber.interruptUnsafe(fiber.id);
  };

  fiber.addObserver((exit) => {
    process.removeListener("SIGINT", onSignal);
    process.removeListener("SIGTERM", onSignal);
    teardown(exit, (code) => {
      if (receivedSignal || code !== 0) {
        process.exit(code);
      }
    });
  });

  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);
});

/**
 * Runs an entry-point program until it completes or the process receives SIGINT/SIGTERM.
 *
 * Effect's built-in failure report is disabled: it runs outside the program's logger layer and
 * writes to stdout, which the MCP stdio transport reserves for JSON-RPC frames. Programs log their
 * own failures inside their observability layer (see `logFailures`) and exit non-zero by failing.
 */
export function runMain<A, E>(program: Effect.Effect<A, E>): void {
  runNodeMain(program, { disableErrorReporting: true });
}

/** Logs a failing program's cause at error level, then lets the failure continue. */
export function logFailures<A, E, R>(program: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> {
  return program.pipe(Effect.tapCause((cause) => Effect.logError("Program failed", cause)));
}
