#!/usr/bin/env node
// Launches, drives, and tears down an isolated memora stack (GraphQL API, MCP HTTP server,
// worker CLI, SvelteKit web UI) and records evidence for each step.
// Usage: node .agents/skills/verify-memora/scripts/memora-verify.mjs help
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../../..");
const VERIFY_ROOT = path.resolve(process.env.MEMORA_VERIFY_ROOT ?? path.join(REPO_ROOT, ".memora", "verify"));
const CURRENT_FILE = path.join(VERIFY_ROOT, "current");
const TEAM_ID = "team-context-engine";
const PROJECT_ID = "memora";
const API_CALLER = "verify-reviewer";
const MCP_CALLER = "verify-agent";
const SAMPLE_DATA_MARKER = "art-worker-test-session";
const MIGRATION_COUNT = readdirSync(path.join(REPO_ROOT, "packages/db/migrations")).filter((file) =>
  file.endsWith(".sql"),
).length;

const USAGE = `memora-verify: drive an isolated memora stack and record evidence.

Commands (all but launch act on the current run; pass --run <id> or set MEMORA_VERIFY_RUN to pick another):
  launch [--web] [--seed] [--no-build]    Build, migrate a fresh database, start the API and MCP
                                          HTTP server (and the web UI with --web), wait until usable.
  doctor                                  Read-only health check of the current run. Exit 1 if unusable.
  path <db|artifacts|evidence|run|api|mcp|web>
                                          Print a path or base URL of the current run.
  graphql <label> <query|@file> [variables-json] [--allow-errors]
                                          POST a GraphQL operation to the API.
  mcp <label> <method> [params-json] [--allow-errors]
                                          Open an MCP session over HTTP and send one JSON-RPC request.
  worker <label> <job-id> | worker <label> --limit <n>
                                          Run the worker CLI once against the run's database.
  sql <label> <select-statement>          Read-only SQLite query against the run's database.
  web <label> <step>...                   Drive the web UI in headless Chromium. Steps run in order:
                                          --open <path>  --click <accessible name>  --fill <label>=<value>
                                          --expect-text <text>  --expect-no-text <text>
                                          --screenshot <name>  --text <name>  --aria <name>
  cleanup                                 Stop the services this run started, archive logs into
                                          evidence/, delete state/. Evidence is kept.
  evidence                                List the current run's evidence files.
  compare <baseline-run-id>               Diff this run's evidence against an earlier run of the same
                                          journey, ignoring IDs, timestamps, ports, and run IDs.
                                          Exit 1 when they differ.

Evidence is written to ${path.relative(REPO_ROOT, VERIFY_ROOT)}/<run-id>/evidence/ and survives cleanup.`;

async function main(argv) {
  const [command, ...rest] = argv;
  const { flags, positional } = splitFlags(rest);

  switch (command) {
    case "launch":
      return launch(flags);
    case "doctor":
      return doctor(loadRun(flags));
    case "path":
      return printPath(loadRun(flags), positional[0]);
    case "graphql":
      return graphql(loadRun(flags), positional, flags);
    case "mcp":
      return mcp(loadRun(flags), positional, flags);
    case "worker":
      return worker(loadRun(flags), positional, flags);
    case "sql":
      return sql(loadRun(flags), positional);
    case "web":
      return web(loadRun(flags), rest);
    case "cleanup":
      return cleanup(loadRun(flags));
    case "evidence":
      return listEvidence(loadRun(flags));
    case "compare":
      return compareEvidence(loadRun(flags), positional);
    case undefined:
    case "help":
    case "--help":
      console.log(USAGE);
      return 0;
    default:
      console.error(`Unknown command: ${command}\n\n${USAGE}`);
      return 2;
  }
}

// ---------------------------------------------------------------------------------------------
// Run state

function splitFlags(args) {
  const flags = {};
  const positional = [];

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === "--run" || argument === "--limit") {
      flags[argument.slice(2)] = args[index + 1];
      index += 1;
    } else if (argument.startsWith("--") && !argument.includes(" ")) {
      flags[argument.slice(2)] = true;
    } else {
      positional.push(argument);
    }
  }

  return { flags, positional };
}

function loadRun(flags) {
  const runId =
    (typeof flags.run === "string" ? flags.run : undefined) ??
    process.env.MEMORA_VERIFY_RUN ??
    (existsSync(CURRENT_FILE) ? readFileSync(CURRENT_FILE, "utf8").trim() : undefined);

  if (!runId) {
    throw new UsageError("No current run. Start one with `memora-verify.mjs launch`.");
  }

  const runFile = path.join(VERIFY_ROOT, runId, "run.json");
  if (!existsSync(runFile)) {
    throw new UsageError(`Run ${runId} not found at ${runFile}.`);
  }

  return JSON.parse(readFileSync(runFile, "utf8"));
}

function saveRun(run) {
  writeFileSync(path.join(run.paths.runDir, "run.json"), `${JSON.stringify(run, null, 2)}\n`);
}

function requireRunning(run) {
  if (run.status !== "running") {
    throw new UsageError(`Run ${run.runId} is ${run.status}; launch a new run.`);
  }
}

function git(...args) {
  return spawnSync("git", args, { cwd: REPO_ROOT, encoding: "utf8" }).stdout;
}

function gitFingerprint() {
  const buildInputs = ["apps", "packages", "scripts", "pnpm-lock.yaml"];
  // Tree hashes change only when committed build inputs change, so committing docs or evidence
  // notes mid-run does not mark the running build as stale. Uncommitted edits count through the
  // diff and the untracked-file list.
  const source = [
    git("rev-parse", "HEAD:apps", "HEAD:packages", "HEAD:scripts"),
    git("diff", "HEAD", "--", ...buildInputs),
    git("ls-files", "--others", "--exclude-standard", "--", ...buildInputs),
  ].join("\n");

  return {
    head: git("rev-parse", "HEAD").trim(),
    sourceHash: createHash("sha256").update(source).digest("hex").slice(0, 12),
  };
}

function evidencePath(run, label, extension) {
  const existing = readdirSync(run.paths.evidenceDir)
    .map((file) => /^(\d{3})-/.exec(file)?.[1])
    .filter(Boolean)
    .map(Number);
  const sequence = String(Math.max(0, ...existing) + 1).padStart(3, "0");
  const slug =
    label
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/g, "-")
      .replaceAll(/^-|-$/g, "") || "step";

  return path.join(run.paths.evidenceDir, `${sequence}-${slug}.${extension}`);
}

function writeEvidence(run, label, extension, content) {
  const file = evidencePath(run, label, extension);
  writeFileSync(
    file,
    typeof content === "string" || Buffer.isBuffer(content) ? content : `${JSON.stringify(content, null, 2)}\n`,
  );
  logStep(run, `${label} -> ${path.basename(file)}`);
  return file;
}

function logStep(run, line) {
  appendFileSync(path.join(run.paths.evidenceDir, "steps.log"), `${new Date().toISOString()} ${line}\n`);
}

// ---------------------------------------------------------------------------------------------
// launch / doctor / cleanup

async function launch(flags) {
  const now = new Date();
  const runId = `${now.toISOString().replaceAll(/[-:]/g, "").replace("T", "-").slice(0, 15)}-${randomBytes(2).toString("hex")}`;
  const runDir = path.join(VERIFY_ROOT, runId);
  const stateDir = path.join(runDir, "state");
  const run = {
    createdAt: now.toISOString(),
    git: gitFingerprint(),
    identities: { api: API_CALLER, mcp: MCP_CALLER, project: PROJECT_ID, team: TEAM_ID },
    paths: {
      artifactRoot: path.join(stateDir, "artifacts"),
      database: path.join(stateDir, "memora.sqlite"),
      evidenceDir: path.join(runDir, "evidence"),
      logDir: path.join(stateDir, "logs"),
      runDir,
      stateDir,
    },
    runId,
    services: {},
    status: "starting",
  };

  for (const directory of [run.paths.artifactRoot, run.paths.logDir, run.paths.evidenceDir]) {
    mkdirSync(directory, { recursive: true });
  }
  saveRun(run);
  writeFileSync(CURRENT_FILE, `${runId}\n`);
  logStep(run, `launch ${JSON.stringify({ seed: Boolean(flags.seed), web: Boolean(flags.web) })}`);

  try {
    if (!flags["no-build"]) {
      runChecked(run, "build", "pnpm", [
        "exec",
        "turbo",
        "run",
        "build",
        "--filter=@memora/db",
        "--filter=@memora/api",
        "--filter=@memora/worker",
        "--filter=@memora/mcp",
        "--output-logs=errors-only",
      ]);
    }

    // The db CLI requires MEMORA_DB_DATABASE_PATH even when --database is passed, as DEMO.md does.
    runChecked(run, "migrate", "node", ["packages/db/dist/cli.mjs", "migrate", "--database", run.paths.database], {
      MEMORA_DB_DATABASE_PATH: run.paths.database,
    });

    if (flags.seed) {
      runChecked(run, "seed", "node", [
        "--import",
        "tsx",
        "scripts/seed-demo-memories.ts",
        "--database",
        run.paths.database,
        "--team",
        TEAM_ID,
        "--project",
        PROJECT_ID,
      ]);
    }

    const apiPort = await choosePort("MEMORA_VERIFY_API_PORT");
    startService(run, "api", apiPort, "node", ["apps/api/dist/index.mjs"], {
      MEMORA_API_DATABASE_PATH: run.paths.database,
      MEMORA_API_HOST: "127.0.0.1",
      MEMORA_API_PORT: String(apiPort),
      MEMORA_API_PROJECT_IDS: PROJECT_ID,
      MEMORA_API_TEAM_ID: TEAM_ID,
      MEMORA_API_USER_ID: API_CALLER,
    });
    await waitFor("API ready", 30_000, () => apiReady(run));

    const mcpPort = await choosePort("MEMORA_VERIFY_MCP_PORT");
    startService(run, "mcp", mcpPort, "node", ["packages/mcp/dist/cli.mjs", "--transport=http", `--port=${mcpPort}`], {
      MEMORA_MCP_DATABASE_PATH: run.paths.database,
      MEMORA_MCP_HOST: "127.0.0.1",
      MEMORA_MCP_PROJECT_IDS: PROJECT_ID,
      MEMORA_MCP_TEAM_ID: TEAM_ID,
      MEMORA_MCP_USER_ID: MCP_CALLER,
    });
    await waitFor("MCP ready", 30_000, () => mcpReady(run));

    if (flags.web) {
      const webPort = await choosePort("MEMORA_VERIFY_WEB_PORT");
      startService(
        run,
        "web",
        webPort,
        "pnpm",
        [
          "--filter",
          "@memora/web",
          "exec",
          "vite",
          "dev",
          "--host",
          "127.0.0.1",
          "--port",
          String(webPort),
          "--strictPort",
        ],
        {
          MEMORA_WEB_GRAPHQL_ENDPOINT: `${run.services.api.url}/graphql`,
          MEMORA_WEB_PROJECT_ID: PROJECT_ID,
          MEMORA_WEB_TEAM_ID: TEAM_ID,
        },
      );
      await waitFor("web UI ready", 120_000, () => webReady(run));
    }
  } catch (error) {
    stopServices(run);
    run.status = "failed";
    saveRun(run);
    console.error(`launch failed: ${error.message}`);
    console.error(`Logs: ${run.paths.logDir}. Run \`memora-verify.mjs cleanup\` after inspecting them.`);
    return 1;
  }

  run.status = "running";
  saveRun(run);
  const summary = {
    api: run.services.api.url,
    database: run.paths.database,
    evidence: run.paths.evidenceDir,
    mcp: `${run.services.mcp.url}/mcp`,
    runId,
    web: run.services.web?.url,
  };
  writeEvidence(run, "launch", "json", summary);
  console.log(JSON.stringify(summary, null, 2));
  return 0;
}

function serviceEnvironment() {
  return {
    ...process.env,
    MEMORA_DB_TELEMETRY_ENABLED: "false",
    MEMORA_MCP_TELEMETRY_ENABLED: "false",
    MEMORA_WORKER_TELEMETRY_ENABLED: "false",
    // dotenv never overrides keys that are already set, so empty values keep the repo .env's
    // OTLP endpoints from sending verification telemetry to a developer's collector.
    OTEL_EXPORTER_OTLP_ENDPOINT: "",
    OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: "",
    OTEL_EXPORTER_OTLP_METRICS_ENDPOINT: "",
    OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: "",
    OTEL_SDK_DISABLED: "true",
  };
}

function runChecked(run, label, command, args, environment = {}) {
  const result = spawnSync(command, args, {
    cwd: REPO_ROOT,
    encoding: "utf8",
    env: { ...serviceEnvironment(), ...environment },
    maxBuffer: 64 * 1024 * 1024,
  });
  writeFileSync(path.join(run.paths.logDir, `${label}.log`), `${result.stdout ?? ""}${result.stderr ?? ""}`);

  if (result.status !== 0) {
    throw new Error(`${label} failed with exit code ${result.status}; see ${label}.log`);
  }
}

function startService(run, name, port, command, args, environment) {
  const logFile = path.join(run.paths.logDir, `${name}.log`);
  const output = openSync(logFile, "a");
  const child = spawn(command, args, {
    cwd: REPO_ROOT,
    detached: true,
    env: { ...serviceEnvironment(), ...environment },
    stdio: ["ignore", output, output],
  });
  child.unref();
  run.services[name] = {
    command: [command, ...args].join(" "),
    log: logFile,
    pid: child.pid,
    port,
    url: `http://127.0.0.1:${port}`,
  };
  saveRun(run);
}

async function choosePort(environmentKey) {
  const configured = process.env[environmentKey];
  if (configured) {
    return Number.parseInt(configured, 10);
  }

  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function waitFor(what, timeoutMs, check) {
  const deadline = Date.now() + timeoutMs;
  let lastError = "not ready";

  while (Date.now() < deadline) {
    try {
      const result = await check();
      if (result === true) {
        return;
      }
      lastError = String(result);
    } catch (error) {
      lastError = error.message;
    }
    await sleep(500);
  }

  throw new Error(`${what} timed out after ${timeoutMs} ms (${lastError})`);
}

async function apiReady(run) {
  const health = await fetch(`${run.services.api.url}/health`);
  if (!health.ok) {
    return `health ${health.status}`;
  }

  const response = await postJson(`${run.services.api.url}/graphql`, { query: "{ __typename }" });
  return response.body?.data?.__typename === "Query" ? true : `graphql ${JSON.stringify(response.body)}`;
}

async function mcpReady(run) {
  const health = await fetch(`${run.services.mcp.url}/health`);
  if (!health.ok) {
    return `health ${health.status}`;
  }

  // The HTTP server accepts one MCP session per process, so launch opens it once and every
  // later command reuses it.
  if (!run.services.mcp.session) {
    run.services.mcp.session = await openMcpSession(run);
    saveRun(run);
  }

  const response = await sendMcp(run, run.services.mcp.session, { id: mcpRequestId(), jsonrpc: "2.0", method: "ping" });
  return response.message?.result ? true : `ping failed (${response.status}): ${JSON.stringify(response.message)}`;
}

async function webReady(run) {
  const response = await fetch(`${run.services.web.url}/`);
  if (!response.ok) {
    return `GET / ${response.status}`;
  }

  const html = await response.text();
  if (!html.includes('aria-label="Workspace navigation"')) {
    return "page rendered without the workspace navigation";
  }
  if (html.includes(SAMPLE_DATA_MARKER)) {
    return "web UI is serving bundled sample data instead of the API";
  }

  return true;
}

async function doctor(run) {
  const checks = [];
  const check = async (name, probe) => {
    try {
      const result = await probe();
      checks.push({ name, ok: result === true, detail: result === true ? "ok" : String(result) });
    } catch (error) {
      checks.push({ name, ok: false, detail: error.message });
    }
  };

  await check("run status", () => run.status === "running" || `status is ${run.status}`);

  const current = gitFingerprint();
  await check(
    "build matches checkout",
    () =>
      current.sourceHash === run.git.sourceHash ||
      `apps/, packages/ or scripts/ changed since launch (${run.git.sourceHash} -> ${current.sourceHash}); relaunch`,
  );

  await check("database migrated", () => {
    const database = new DatabaseSync(run.paths.database, { readOnly: true });
    try {
      const { count } = database.prepare("SELECT count(*) AS count FROM __memora_migrations").get();
      return count === MIGRATION_COUNT || `${count} of ${MIGRATION_COUNT} migrations applied`;
    } finally {
      database.close();
    }
  });

  for (const [name, service] of Object.entries(run.services)) {
    await check(`${name} process`, () => processAlive(service.pid) || `pid ${service.pid} is not running`);
    await check(`${name} port owned by this run`, () => portOwnedByGroup(service.port, service.pid));
  }

  if (run.services.api) {
    await check("api usable", () => apiReady(run));
  }
  if (run.services.mcp) {
    await check("mcp usable", () => mcpReady(run));
  }
  if (run.services.web) {
    await check("web UI serving live data", () => webReady(run));
  }

  const healthy = checks.every((entry) => entry.ok);
  console.log(JSON.stringify({ healthy, runId: run.runId, checks }, null, 2));
  return healthy ? 0 : 1;
}

function processAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function portOwnedByGroup(port, groupId) {
  const result = spawnSync("ss", ["-ltnpH", "sport", "=", `:${port}`], { encoding: "utf8" });
  const pids = [...result.stdout.matchAll(/pid=(\d+)/g)].map((match) => Number.parseInt(match[1], 10));

  if (pids.length === 0) {
    return `nothing listens on ${port}`;
  }

  const foreign = pids.filter((pid) => processGroup(pid) !== groupId);
  return foreign.length === 0 || `port ${port} is held by pid ${foreign.join(", ")} outside this run`;
}

function processGroup(pid) {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    return Number.parseInt(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[2], 10);
  } catch {
    return undefined;
  }
}

function stopServices(run) {
  for (const [name, service] of Object.entries(run.services)) {
    if (!service.pid || !processAlive(service.pid)) {
      continue;
    }

    try {
      process.kill(-service.pid, "SIGTERM");
    } catch {
      continue;
    }

    const deadline = Date.now() + 5000;
    while (processAlive(service.pid) && Date.now() < deadline) {
      spawnSync("sleep", ["0.1"]);
    }
    if (processAlive(service.pid)) {
      process.kill(-service.pid, "SIGKILL");
    }
    logStep(run, `stopped ${name} (pid ${service.pid})`);
  }
}

function cleanup(run) {
  stopServices(run);

  if (existsSync(run.paths.logDir)) {
    cpSync(run.paths.logDir, path.join(run.paths.evidenceDir, "logs"), { recursive: true });
  }
  rmSync(run.paths.stateDir, { force: true, recursive: true });

  run.status = "cleaned";
  run.cleanedAt = new Date().toISOString();
  saveRun(run);
  logStep(run, "cleanup");

  if (existsSync(CURRENT_FILE) && readFileSync(CURRENT_FILE, "utf8").trim() === run.runId) {
    rmSync(CURRENT_FILE);
  }

  console.log(
    JSON.stringify(
      { evidence: run.paths.evidenceDir, files: readdirSync(run.paths.evidenceDir), runId: run.runId },
      null,
      2,
    ),
  );
  return 0;
}

function listEvidence(run) {
  console.log(run.paths.evidenceDir);
  for (const file of readdirSync(run.paths.evidenceDir).sort()) {
    console.log(`  ${file}`);
  }
  return 0;
}

// Values that differ between two runs of the same journey and say nothing about behavior. UUIDs are
// numbered by first appearance across the run instead, so a reordering or a swapped ID still differs.
const UUID_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const VOLATILE_EVIDENCE_VALUES = [
  [/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z/g, "<timestamp>"],
  [/\b[A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d{2} [AP]M\b/gi, "<display-time>"],
  [/\d{8}-\d{6}-[0-9a-f]{4}/g, "<run-id>"],
  [/(127\.0\.0\.1|localhost):\d+/g, "$1:<port>"],
  [/"id": \d{13,}/g, '"id": <json-rpc-id>'],
  // dotenv prints a random tip with each "injected env" line.
  [/ \/\/ tip: [^\\]*\\n/g, String.raw` // tip: <dotenv-tip>\n`],
];
const COMPARED_EVIDENCE_FILE = /^\d{3}-.+\.(?:json|txt)$/;
// Evidence holds absolute paths under the checkout that ran the journey, which differs when the
// baseline was recorded in another checkout or worktree and copied over.
const CHECKOUT_ROOT_PATTERN = /((?:\/[\w.@+-]+)+)\/\.memora\/verify\/\d{8}-\d{6}-[0-9a-f]{4}\//;

function findCheckoutRoot(texts) {
  for (const text of texts) {
    const match = CHECKOUT_ROOT_PATTERN.exec(text);
    if (match) {
      return match[1];
    }
  }
  return undefined;
}

function compareEvidence(run, [baselineRunId]) {
  if (!baselineRunId) {
    throw new UsageError("compare expects the baseline run ID, for example `compare 20261229-175706-0703`.");
  }

  const baselineDir = path.join(VERIFY_ROOT, baselineRunId, "evidence");
  if (!existsSync(baselineDir)) {
    throw new UsageError(`No evidence for run ${baselineRunId} at ${baselineDir}.`);
  }

  const compareDir = path.join(run.paths.runDir, `compare-${baselineRunId}`);
  rmSync(compareDir, { force: true, recursive: true });
  for (const [side, evidenceDir] of [
    ["baseline", baselineDir],
    ["current", run.paths.evidenceDir],
  ]) {
    mkdirSync(path.join(compareDir, side), { recursive: true });
    const uuidOrdinals = new Map();
    const files = readdirSync(evidenceDir)
      .filter((name) => COMPARED_EVIDENCE_FILE.test(name))
      .sort();

    const texts = files.map((file) => readFileSync(path.join(evidenceDir, file), "utf8"));
    const checkoutRoot = findCheckoutRoot(texts);

    for (const [index, file] of files.entries()) {
      const withoutCheckoutRoot = checkoutRoot ? texts[index].replaceAll(checkoutRoot, "<checkout>") : texts[index];
      const text = VOLATILE_EVIDENCE_VALUES.reduce(
        (normalized, [pattern, replacement]) => normalized.replaceAll(pattern, replacement),
        withoutCheckoutRoot,
      ).replaceAll(UUID_PATTERN, (uuid) => {
        const key = uuid.toLowerCase();
        if (!uuidOrdinals.has(key)) {
          uuidOrdinals.set(key, uuidOrdinals.size + 1);
        }
        return `<uuid-${uuidOrdinals.get(key)}>`;
      });
      writeFileSync(path.join(compareDir, side, file), text);
    }
  }

  const result = spawnSync("diff", ["-ru", "baseline", "current"], { cwd: compareDir, encoding: "utf8" });
  if (result.status !== 0 && result.status !== 1) {
    throw new Error(`diff failed: ${result.stderr || result.error?.message}`);
  }

  const diffFile = path.join(run.paths.evidenceDir, `compare-${baselineRunId}.diff`);
  writeFileSync(diffFile, result.stdout);
  const compared = readdirSync(path.join(compareDir, "current")).length;
  if (result.status === 0) {
    console.log(`Evidence matches run ${baselineRunId} (${compared} files compared).`);
    return 0;
  }

  console.log(result.stdout);
  console.log(`Evidence differs from run ${baselineRunId}. Diff: ${diffFile}`);
  return 1;
}

function printPath(run, key) {
  const values = {
    api: run.services.api?.url,
    artifacts: run.paths.artifactRoot,
    db: run.paths.database,
    evidence: run.paths.evidenceDir,
    mcp: run.services.mcp ? `${run.services.mcp.url}/mcp` : undefined,
    run: run.paths.runDir,
    web: run.services.web?.url,
  };

  if (!key || !(key in values) || values[key] === undefined) {
    throw new UsageError(`path expects one of: ${Object.keys(values).join(", ")} (and the service must be running)`);
  }

  console.log(values[key]);
  return 0;
}

// ---------------------------------------------------------------------------------------------
// GraphQL, MCP, worker, SQL

async function postJson(url, payload, headers = {}) {
  const response = await fetch(url, {
    body: JSON.stringify(payload),
    headers: { "content-type": "application/json", ...headers },
    method: "POST",
  });
  const text = await response.text();
  let body = text;
  try {
    body = JSON.parse(text);
  } catch {
    // Keep non-JSON bodies as text in the evidence.
  }

  return { body, headers: response.headers, status: response.status };
}

async function graphql(run, [label, queryArgument, variablesArgument], flags) {
  requireRunning(run);
  if (!label || !queryArgument) {
    throw new UsageError("graphql <label> <query|@file> [variables-json]");
  }

  const query = queryArgument.startsWith("@") ? readFileSync(queryArgument.slice(1), "utf8") : queryArgument;
  const variables = variablesArgument ? JSON.parse(variablesArgument) : undefined;
  const response = await postJson(`${run.services.api.url}/graphql`, { query, variables });
  writeEvidence(run, label, "json", {
    kind: "graphql",
    request: { query, variables },
    response: { body: response.body, status: response.status },
  });
  console.log(JSON.stringify(response.body, null, 2));

  const failed = response.status >= 400 || Boolean(response.body?.errors);
  return failed && !flags["allow-errors"] ? 1 : 0;
}

// Request IDs must not repeat within the shared session across CLI invocations.
function mcpRequestId() {
  return Date.now() * 1000 + Math.floor(Math.random() * 1000);
}

async function sendMcp(run, session, message) {
  const headers = { accept: "application/json, text/event-stream" };
  if (session) {
    headers["mcp-session-id"] = session.id;
    headers["mcp-protocol-version"] = session.protocolVersion;
  }

  const response = await fetch(`${run.services.mcp.url}/mcp`, {
    body: JSON.stringify(message),
    headers: { "content-type": "application/json", ...headers },
    method: "POST",
  });
  const text = await response.text();
  const messages = response.headers.get("content-type")?.includes("text/event-stream")
    ? text
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => JSON.parse(line.slice(5)))
    : text
      ? [JSON.parse(text)]
      : [];

  return {
    message: messages.find((candidate) => candidate.id === message.id),
    sessionId: response.headers.get("mcp-session-id"),
    status: response.status,
  };
}

async function openMcpSession(run) {
  const initialize = {
    id: mcpRequestId(),
    jsonrpc: "2.0",
    method: "initialize",
    params: {
      capabilities: {},
      clientInfo: { name: "memora-verify", version: "1.0.0" },
      protocolVersion: "2025-06-18",
    },
  };
  const response = await sendMcp(run, undefined, initialize);
  if (!response.message?.result || !response.sessionId) {
    throw new Error(`MCP initialize failed (${response.status}): ${JSON.stringify(response.message)}`);
  }

  const session = { id: response.sessionId, protocolVersion: response.message.result.protocolVersion };
  await sendMcp(run, session, { jsonrpc: "2.0", method: "notifications/initialized" });
  return session;
}

async function mcp(run, [label, method, paramsArgument], flags) {
  requireRunning(run);
  if (!label || !method) {
    throw new UsageError("mcp <label> <method> [params-json]");
  }

  const params = paramsArgument ? JSON.parse(paramsArgument) : undefined;
  const request = { id: mcpRequestId(), jsonrpc: "2.0", method, params };
  const response = await sendMcp(run, run.services.mcp.session, request);
  writeEvidence(run, label, "json", {
    kind: "mcp",
    request,
    response: { message: response.message, status: response.status },
  });
  console.log(JSON.stringify(response.message, null, 2));

  const failed = !response.message || Boolean(response.message.error) || response.message.result?.isError === true;
  return failed && !flags["allow-errors"] ? 1 : 0;
}

function worker(run, [label, jobId], flags) {
  requireRunning(run);
  const limit = typeof flags.limit === "string" ? flags.limit : undefined;
  if (!label || (!jobId && !limit)) {
    throw new UsageError("worker <label> <job-id> | worker <label> --limit <n>");
  }

  const args = ["apps/worker/dist/cli.mjs", ...(jobId ? [jobId] : [])];
  const result = spawnSync("node", args, {
    cwd: REPO_ROOT,
    encoding: "utf8",
    env: {
      ...serviceEnvironment(),
      MEMORA_WORKER_ARTIFACT_ROOT: run.paths.artifactRoot,
      MEMORA_WORKER_DATABASE_PATH: run.paths.database,
      ...(limit ? { MEMORA_WORKER_JOB_LIMIT: limit } : null),
    },
    timeout: 120_000,
  });
  writeEvidence(run, label, "json", {
    command: `node ${args.join(" ")}`,
    exitCode: result.status,
    kind: "worker",
    stderr: result.stderr,
    stdout: result.stdout,
  });
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
  console.log(`exit code ${result.status}`);
  return result.status === 0 ? 0 : 1;
}

function sql(run, [label, statement]) {
  if (!label || !statement) {
    throw new UsageError("sql <label> <select-statement>");
  }

  const database = new DatabaseSync(run.paths.database, { readOnly: true });
  try {
    let rows;
    try {
      rows = database.prepare(statement).all();
    } catch (error) {
      throw new UsageError(`SQL error: ${error.message}`, { cause: error });
    }
    writeEvidence(run, label, "json", { kind: "sql", rows, statement });
    console.log(JSON.stringify(rows, null, 2));
    return 0;
  } finally {
    database.close();
  }
}

// ---------------------------------------------------------------------------------------------
// Web UI through headless Chromium (Chrome DevTools Protocol over Node's built-in WebSocket)

async function web(run, args) {
  requireRunning(run);
  const [label, ...steps] = args.filter((argument, index) => !(argument === "--run" || args[index - 1] === "--run"));
  if (!run.services.web) {
    throw new UsageError("The web UI is not running; launch with --web.");
  }
  if (!label || steps.length === 0) {
    throw new UsageError("web <label> --open <path> [--click <name>] [--expect-text <text>] ...");
  }

  const browser = await launchBrowser(run);
  const transcript = [];
  let exitCode = 0;

  try {
    for (let index = 0; index < steps.length; index += 2) {
      const step = steps[index];
      const value = steps[index + 1];
      if (value === undefined) {
        throw new UsageError(`${step} needs a value`);
      }

      const result = await runBrowserStep(run, browser.page, step, value);
      transcript.push({ result, step, value });
      if (result.ok === false) {
        exitCode = 1;
        const screenshot = await captureScreenshot(run, browser.page, `${label}-failure`);
        transcript.push({ result: { screenshot }, step: "failure-screenshot" });
        break;
      }
    }
  } catch (error) {
    exitCode = 1;
    transcript.push({ error: error.message });
  }

  writeEvidence(run, label, "json", { kind: "web", steps: transcript });
  console.log(JSON.stringify(transcript, null, 2));
  await browser.close();
  return exitCode;
}

async function runBrowserStep(run, page, step, value) {
  switch (step) {
    case "--open": {
      await page.navigate(new URL(value, run.services.web.url).href);
      return { ok: true, url: await page.evaluate("location.href") };
    }
    case "--click": {
      const navigation = page.watchNavigation();
      const result = await page.evaluate(`(${clickByAccessibleName.toString()})(${JSON.stringify(value)})`);
      if (!result.clicked) {
        navigation.cancel();
        return { ok: false, reason: `no visible button or link named "${value}"`, ...result };
      }
      await navigation.settle();
      return { ok: true, ...result };
    }
    case "--fill": {
      const separator = value.indexOf("=");
      const fieldLabel = value.slice(0, separator);
      const fieldValue = value.slice(separator + 1);
      const result = await page.evaluate(
        `(${fillByLabel.toString()})(${JSON.stringify(fieldLabel)}, ${JSON.stringify(fieldValue)})`,
      );
      return result.filled ? { ok: true, ...result } : { ok: false, reason: `no field labelled "${fieldLabel}"` };
    }
    case "--expect-text": {
      const found = await page.waitForText(value, 15_000);
      return found ? { ok: true } : { ok: false, reason: `text "${value}" did not appear within 15 s` };
    }
    case "--expect-no-text": {
      const text = await page.evaluate("document.body.innerText");
      return containsText(text, value) ? { ok: false, reason: `unexpected text "${value}" is visible` } : { ok: true };
    }
    case "--screenshot":
      return { ok: true, screenshot: await captureScreenshot(run, page, value) };
    case "--text": {
      const text = await page.evaluate("document.body.innerText");
      return { file: path.basename(writeEvidence(run, value, "txt", text)), ok: true };
    }
    case "--aria": {
      const { nodes } = await page.send("Accessibility.getFullAXTree");
      return { file: path.basename(writeEvidence(run, value, "aria.txt", renderAccessibilityTree(nodes))), ok: true };
    }
    default:
      throw new UsageError(`Unknown web step ${step}`);
  }
}

// Renders the accessibility tree as indented `- role "name"` lines, skipping unnamed generic
// wrappers so the snapshot reads like the page's landmarks, headings, controls, and text.
function renderAccessibilityTree(nodes) {
  const byId = new Map(nodes.map((node) => [node.nodeId, node]));
  const lines = [];
  const visit = (node, depth) => {
    const role = node.role?.value ?? "unknown";
    const name = String(node.name?.value ?? "")
      .replaceAll(/\s+/g, " ")
      .trim();
    const hidden = node.ignored || role === "InlineTextBox" || role === "LineBreak";
    const transparent = hidden || ((role === "generic" || role === "none" || role === "StaticText") && !name);
    let childDepth = depth;

    if (!transparent) {
      const label = role === "StaticText" ? "text" : role;
      lines.push(`${"  ".repeat(depth)}- ${label}${name ? ` ${JSON.stringify(name.slice(0, 200))}` : ""}`);
      childDepth = depth + 1;
    }
    if (role === "StaticText") {
      return;
    }
    for (const childId of node.childIds ?? []) {
      const child = byId.get(childId);
      if (child) {
        visit(child, childDepth);
      }
    }
  };

  const root = nodes.find((node) => !node.parentId) ?? nodes[0];
  if (root) {
    visit(root, 0);
  }
  return `${lines.join("\n")}\n`;
}

async function captureScreenshot(run, page, name) {
  const { data } = await page.send("Page.captureScreenshot", { captureBeyondViewport: true, format: "png" });
  return path.basename(writeEvidence(run, name, "png", Buffer.from(data, "base64")));
}

// clickByAccessibleName and fillByLabel are serialized with toString() and evaluated inside the
// page, so their helpers must stay inside them.
function clickByAccessibleName(name) {
  // oxlint-disable-next-line unicorn/consistent-function-scoping -- runs inside the page
  const normalize = (value) => (value ?? "").replaceAll(/\s+/g, " ").trim();
  const accessibleName = (element) =>
    normalize(element.getAttribute("aria-label") || element.innerText || element.value);
  const visible = [
    ...document.querySelectorAll('button, a[href], [role="button"], [role="tab"], input[type="submit"]'),
  ].filter((element) => {
    const box = element.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && !element.disabled;
  });
  const exact = visible.filter((element) => accessibleName(element) === name);
  const prefix = visible.filter((element) => accessibleName(element).startsWith(name));
  const matches = exact.length > 0 ? exact : prefix;

  if (matches.length === 0) {
    return { clicked: false, matches: 0 };
  }

  matches[0].scrollIntoView({ block: "center" });
  matches[0].click();
  return { clicked: true, matches: matches.length, name: accessibleName(matches[0]) };
}

function fillByLabel(label, value) {
  // oxlint-disable-next-line unicorn/consistent-function-scoping -- runs inside the page
  const normalize = (text) => (text ?? "").replaceAll(/\s+/g, " ").trim().toLowerCase();
  const wanted = normalize(label);
  const fields = [...document.querySelectorAll("input, textarea, select")];
  const field = fields.find((element) => {
    const names = [
      element.getAttribute("aria-label"),
      element.getAttribute("placeholder"),
      element.getAttribute("name"),
      element.closest("label")?.innerText,
      element.id ? document.querySelector(`label[for="${element.id}"]`)?.innerText : undefined,
    ];
    return names.some((candidate) => normalize(candidate).startsWith(wanted));
  });

  if (!field) {
    return { filled: false };
  }

  // Svelte's bind:value reads the element on input events, so a plain assignment is enough.
  field.value = value;
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.dispatchEvent(new Event("change", { bubbles: true }));
  return { field: field.getAttribute("name") ?? field.tagName.toLowerCase(), filled: true };
}

async function launchBrowser(run) {
  const profile = path.join(run.paths.stateDir, `chromium-${randomBytes(3).toString("hex")}`);
  const chromium = spawn(
    process.env.MEMORA_VERIFY_CHROMIUM ?? "chromium",
    [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      "--window-size=1440,1000",
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );

  const browserUrl = await new Promise((resolve, reject) => {
    let output = "";
    const timer = setTimeout(() => reject(new Error(`Chromium did not start: ${output.slice(-500)}`)), 20_000);
    chromium.stderr.on("data", (chunk) => {
      output += chunk;
      const match = output.match(/DevTools listening on (ws:\/\/\S+)/);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });
    chromium.once("exit", (code) => reject(new Error(`Chromium exited with ${code}: ${output.slice(-500)}`)));
  });

  const debuggingOrigin = new URL(browserUrl).origin.replace("ws:", "http:");
  const targets = await (await fetch(`${debuggingOrigin}/json/list`)).json();
  const target = targets.find((candidate) => candidate.type === "page");
  const page = await connectPage(target.webSocketDebuggerUrl);

  return {
    async close() {
      page.close();
      const exited = new Promise((resolve) => {
        chromium.once("exit", resolve);
      });
      chromium.kill("SIGTERM");
      if ((await Promise.race([exited.then(() => true), sleep(5000).then(() => false)])) === false) {
        chromium.kill("SIGKILL");
        await exited;
      }
      rmSync(profile, { force: true, maxRetries: 5, recursive: true, retryDelay: 200 });
    },
    page,
  };
}

async function connectPage(webSocketUrl) {
  const socket = new WebSocket(webSocketUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", () => reject(new Error("CDP connection failed")), { once: true });
  });

  let nextId = 1;
  const pending = new Map();
  const listeners = new Set();
  const inflight = new Set();
  let lastNetworkActivity = Date.now();

  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { reject, resolve } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) {
        reject(new Error(message.error.message));
      } else {
        resolve(message.result);
      }
      return;
    }

    if (message.method === "Network.requestWillBeSent") {
      inflight.add(message.params.requestId);
      lastNetworkActivity = Date.now();
    } else if (message.method === "Network.loadingFinished" || message.method === "Network.loadingFailed") {
      inflight.delete(message.params.requestId);
      lastNetworkActivity = Date.now();
    }
    for (const listener of listeners) {
      listener(message);
    }
  });

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { reject, resolve });
      socket.send(JSON.stringify({ id, method, params }));
    });

  const waitForEvent = (method, timeoutMs) =>
    new Promise((resolve) => {
      const timer = setTimeout(() => {
        listeners.delete(listener);
        resolve(false);
      }, timeoutMs);
      const listener = (message) => {
        if (message.method === method) {
          clearTimeout(timer);
          listeners.delete(listener);
          resolve(true);
        }
      };
      listeners.add(listener);
    });

  // Navigation and hydration are finished when the load event fired and no request has been
  // in flight for 500 ms (Vite serves modules one request at a time in dev mode).
  const settle = async (timeoutMs = 30_000) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const ready = await evaluate("document.readyState");
      if (ready === "complete" && inflight.size === 0 && Date.now() - lastNetworkActivity > 500) {
        return;
      }
      await sleep(100);
    }
  };

  const evaluate = async (expression) => {
    const { exceptionDetails, result } = await send("Runtime.evaluate", {
      awaitPromise: true,
      expression,
      returnByValue: true,
    });
    if (exceptionDetails) {
      throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    }
    return result.value;
  };

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Network.enable");
  await send("Accessibility.enable");

  return {
    close: () => socket.close(),
    evaluate,
    async navigate(url) {
      const loaded = waitForEvent("Page.loadEventFired", 60_000);
      await send("Page.navigate", { url });
      await loaded;
      await settle();
    },
    send,
    watchNavigation() {
      const started = waitForEvent("Page.frameStartedLoading", 1000);
      let cancelled = false;
      return {
        cancel() {
          cancelled = true;
        },
        async settle() {
          if (cancelled) {
            return;
          }
          if (await started) {
            await waitForEvent("Page.loadEventFired", 60_000);
          }
          await settle();
        },
      };
    },
    async waitForText(text, timeoutMs) {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (containsText(await evaluate("document.body.innerText"), text)) {
          return true;
        }
        await sleep(200);
      }
      return false;
    },
  };
}

// ---------------------------------------------------------------------------------------------

class UsageError extends Error {}

// innerText applies CSS text-transform (statuses render uppercase) and layout whitespace, so
// text assertions compare case-insensitively with collapsed whitespace.
function containsText(haystack, needle) {
  return normalizeText(haystack).includes(normalizeText(needle));
}

function normalizeText(value) {
  return value.replaceAll(/\s+/g, " ").trim().toLowerCase();
}

function sleep(milliseconds) {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof UsageError ? error.message : (error.stack ?? String(error)));
  process.exitCode = error instanceof UsageError ? 2 : 1;
}
