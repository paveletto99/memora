import { Cause, Effect, Exit, Predicate, Runtime } from "effect";

// Failures `logFailures` already wrote through the program's logger. runMain reports every other
// failure on stderr, which covers programs that fail before their logger is configured (a setting
// that fails to parse while the observability layer is built, LogTape failing to configure).
const loggedFailures = new WeakSet<object>();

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
    if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause) && !wasLogged(exit.cause)) {
      process.stderr.write(`${Cause.pretty(exit.cause)}\n`);
    }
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
 * Effect's built-in failure report is disabled: it writes to stdout, which the MCP stdio transport
 * reserves for JSON-RPC frames. Programs log their own failures inside their observability layer with
 * `logFailures`; a failure that was not logged that way is printed on stderr. A failing program exits
 * non-zero.
 */
export function runMain<A, E>(program: Effect.Effect<A, E>): void {
  runNodeMain(program, { disableErrorReporting: true });
}

/**
 * Logs a failing program at error level, with the failure's message as the log message and the full
 * cause (with stack traces) as the record's `cause`, then lets the failure continue. Interruption is
 * a normal shutdown and is not logged.
 */
export function logFailures<A, E, R>(program: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> {
  return program.pipe(
    Effect.tapCause((cause) => {
      if (Cause.hasInterruptsOnly(cause)) {
        return Effect.void;
      }

      const failure = Cause.squash(cause);
      return Effect.logError(Predicate.isError(failure) ? failure.message : String(failure), cause).pipe(
        Effect.andThen(
          Effect.sync(() => {
            if (Predicate.isObject(failure)) {
              loggedFailures.add(failure);
            }
          }),
        ),
      );
    }),
  );
}

function wasLogged(cause: Cause.Cause<unknown>): boolean {
  const failure = Cause.squash(cause);
  return Predicate.isObject(failure) && loggedFailures.has(failure);
}
