import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "@effect/vitest";

// runMain owns the process (signals, exit codes, stderr), so these tests run small programs in child
// processes against the TypeScript sources.
const PACKAGE_DIR = fileURLToPath(new URL("../..", import.meta.url));
const RUN_MAIN = JSON.stringify(new URL("./runMain.ts", import.meta.url).href);
const NODE_ARGS = ["--import", "tsx", "--input-type=module", "-e"];

function runProgram(source: string) {
  return spawnSync(process.execPath, [...NODE_ARGS, source], { cwd: PACKAGE_DIR, encoding: "utf8", timeout: 20_000 });
}

describe("runMain", () => {
  it("prints a failure that was never logged on stderr and exits 1", () => {
    const result = runProgram(`
      import { Effect } from "effect";
      import { runMain } from ${RUN_MAIN};
      runMain(Effect.fail(new Error("LOG_LEVEL must be one of trace, debug, info")));
    `);

    expect(result.status).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("LOG_LEVEL must be one of trace, debug, info");
  });

  it("does not report a failure again after logFailures logged it", () => {
    const result = runProgram(`
      import { Effect, Logger } from "effect";
      import { logFailures, runMain } from ${RUN_MAIN};
      const stderrLogger = Logger.make(({ message }) => process.stderr.write("logged " + JSON.stringify(message) + "\\n"));
      runMain(logFailures(Effect.fail(new Error("disk full"))).pipe(Effect.provide(Logger.layer([stderrLogger]))));
    `);

    expect(result.status).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toBe('logged ["disk full"]\n');
  });

  it("treats SIGTERM as a shutdown: finalizers run, nothing is reported, and the signal ends the process", async () => {
    const result = await signalProgram(
      `
      runMain(logFailures(Effect.gen(function* () {
        yield* Effect.addFinalizer(() => Effect.sync(() => process.stderr.write("released\\n")));
        process.stderr.write("ready\\n");
        return yield* Effect.never;
      }).pipe(Effect.scoped)));
      `,
      [{ after: "ready\n", signal: "SIGTERM" }],
    );

    expect(result).toEqual({ code: null, signal: "SIGTERM", stderr: "ready\nreleased\n" });
  });

  it("stops waiting for finalizers at a second signal", async () => {
    const result = await signalProgram(
      `
      runMain(Effect.gen(function* () {
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => process.stderr.write("releasing\\n")).pipe(Effect.andThen(Effect.never)),
        );
        process.stderr.write("ready\\n");
        return yield* Effect.never;
      }).pipe(Effect.scoped));
      `,
      [
        { after: "ready\n", signal: "SIGTERM" },
        { after: "releasing\n", signal: "SIGINT" },
      ],
    );

    expect(result).toEqual({ code: null, signal: "SIGINT", stderr: "ready\nreleasing\n" });
  });
});

// Runs a program that imports Effect and runMain in a child process and sends each signal once
// stderr contains the text before it. Resolves with how the process ended.
async function signalProgram(
  source: string,
  steps: ReadonlyArray<{ readonly after: string; readonly signal: NodeJS.Signals }>,
): Promise<{ code: number | null; signal: NodeJS.Signals | null; stderr: string }> {
  const child = spawn(
    process.execPath,
    [...NODE_ARGS, `import { Effect } from "effect"; import { logFailures, runMain } from ${RUN_MAIN};\n${source}`],
    { cwd: PACKAGE_DIR },
  );
  let stderr = "";
  let nextStep = 0;
  child.stderr.on("data", (chunk: Buffer) => {
    stderr += chunk.toString();
    const step = steps[nextStep];
    if (step && stderr.includes(step.after)) {
      nextStep += 1;
      child.kill(step.signal);
    }
  });

  const [code, signal] = await new Promise<[number | null, NodeJS.Signals | null]>((resolve) => {
    child.on("exit", (exitCode, exitSignal) => resolve([exitCode, exitSignal]));
  });

  return { code, signal, stderr };
}
