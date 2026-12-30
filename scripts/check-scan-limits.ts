#!/usr/bin/env node
/**
 * Fails when source code adds a scan capped by a `*_SCAN_LIMIT` constant. Such a scan reads a team's
 * newest rows up to the cap and then filters them in code, by visibility, project, status, or query
 * text. Once a team has more rows than the cap, rows that pass the filter are left out without any
 * error. Filter in the repository query instead, as `ListSkillsOptions.projectIds` does, and cap only
 * the rows you return.
 *
 * BASELINE lists the capped scans that predate this check, which are bugs still to fix. Each count is
 * the number of references to a `*_SCAN_LIMIT` constant in that file, outside comments and the
 * constant's declaration. The check fails when a count goes down as well as up: lower the baseline
 * when you remove a capped scan, so that a new one cannot take its place unnoticed.
 */
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";

const REPOSITORY_ROOT = join(import.meta.dirname, "..");
const SOURCE_FILES = ["apps/*/src/**/*.ts", "packages/*/src/**/*.ts"];
const TEST_FILE = /\.test\.ts$/;

const SCAN_LIMIT = /\b[A-Z][A-Z0-9_]*_SCAN_LIMIT\b/g;
const SCAN_LIMIT_DECLARATION = /\b(?:const|let|var)\s+[A-Z][A-Z0-9_]*_SCAN_LIMIT\b/g;
const COMMENT = /\/\*[\s\S]*?\*\/|\/\/.*$/gm;

const BASELINE: Readonly<Record<string, number>> = {
  "apps/api/src/services.ts": 2,
  "apps/worker/src/worker.ts": 7,
  "packages/mcp/src/tools.ts": 6,
};

function cappedScans(source: string): number {
  const code = source.replaceAll(COMMENT, "");

  return (code.match(SCAN_LIMIT)?.length ?? 0) - (code.match(SCAN_LIMIT_DECLARATION)?.length ?? 0);
}

const sourceFiles = globSync(SOURCE_FILES, { cwd: REPOSITORY_ROOT }).filter((file) => !TEST_FILE.test(file));
const counts = new Map(
  sourceFiles.map((file) => [file, cappedScans(readFileSync(join(REPOSITORY_ROOT, file), "utf8"))]),
);
const files = [...new Set([...counts.keys(), ...Object.keys(BASELINE)])].sort();

const added = files.filter((file) => (counts.get(file) ?? 0) > (BASELINE[file] ?? 0));
const removed = files.filter((file) => (counts.get(file) ?? 0) < (BASELINE[file] ?? 0));
const countLine = (file: string) => `  ${file}: ${counts.get(file) ?? 0} capped scans, baseline ${BASELINE[file] ?? 0}`;

if (added.length > 0) {
  console.error(
    [
      "These files add scans capped by a *_SCAN_LIMIT constant:",
      ...added.map(countLine),
      "A capped scan filtered in code leaves out matching rows once a team has more rows than the cap.",
      "Filter in the repository query instead, as ListSkillsOptions.projectIds does.",
    ].join("\n"),
  );
  process.exitCode = 1;
}

if (removed.length > 0) {
  console.error(
    [
      "These files have fewer capped scans than their baseline; lower it in scripts/check-scan-limits.ts:",
      ...removed.map(countLine),
    ].join("\n"),
  );
  process.exitCode = 1;
}

if (added.length === 0 && removed.length === 0) {
  console.log(`No new capped scans in ${sourceFiles.length} source files.`);
}
