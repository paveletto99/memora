#!/usr/bin/env node
/**
 * Fails when agent-facing text names a repository path or links a file that does not exist. Paths that
 * went stale (directories that were never created, files that moved) were the most common error in
 * these files.
 *
 * Instruction files (AGENTS.md, docs/effect.md) are checked for paths in inline code, relative Markdown
 * links, and the first column of fenced `text` blocks, which hold directory layouts. Skills are checked
 * for inline code under a repository directory or the skill's own directories, and relative links;
 * their code blocks show example code with made-up paths. A path may be relative to the repository
 * root, the document, or the skill, and may be a glob.
 */
import { existsSync, globSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

const REPOSITORY_ROOT = join(import.meta.dirname, "..");
const INSTRUCTION_FILES = ["AGENTS.md", "apps/*/AGENTS.md", "packages/*/AGENTS.md", "docs/effect.md"];
const SKILL_FILES = [".agents/skills/**/*.md"];

const REPOSITORY_DIRECTORY = /^(?:apps|packages|docs|prompts|scripts|\.agents|\.github)(?:\/|$)/;
const SKILL_DIRECTORY = /^(?:scripts|references|features|assets)\//;
const RELATIVE_PATH = /^(?:src|\.{1,2})\//;
const FILE_NAME = /\.(?:ts|js|mjs|cjs|svelte|md|json|jsonc|sql|sh|yaml|yml)$/;
const PATH_CHARACTERS = /^[\w.*{},+@-]+(?:\/[\w.*{},+@-]*)*$/;

const FENCED_BLOCK = /^(```|~~~)([^\n]*)\n([\s\S]*?)^\1[ \t]*$/gm;

function inlineCode(prose: string): Array<string> {
  return [...prose.matchAll(/`([^`\s]+)`/g)].map((match) => match[1] ?? "");
}

function relativeLinks(prose: string): Array<string> {
  return [...prose.matchAll(/\]\(([^)\s]+)\)/g)].flatMap((match) => {
    const link = (match[1] ?? "").replace(/#.*$/, "");

    return link === "" || /^[a-z][a-z0-9+.-]*:/i.test(link) ? [] : [link];
  });
}

function instructionPaths(markdown: string): Array<string> {
  const prose = markdown.replaceAll(FENCED_BLOCK, "");
  const layoutColumns = [...markdown.matchAll(FENCED_BLOCK)]
    .filter((block) => ["", "text"].includes((block[2] ?? "").trim()))
    .flatMap((block) => (block[3] ?? "").split("\n").map((line) => line.trim().split(/\s+/)[0] ?? ""))
    .filter((token) => REPOSITORY_DIRECTORY.test(token));
  const code = inlineCode(prose).filter(
    (span) =>
      PATH_CHARACTERS.test(span) &&
      (REPOSITORY_DIRECTORY.test(span) || RELATIVE_PATH.test(span) || (span.includes("/") && FILE_NAME.test(span))),
  );

  return [...layoutColumns, ...code, ...relativeLinks(prose)];
}

function skillPaths(markdown: string): Array<string> {
  const prose = markdown.replaceAll(FENCED_BLOCK, "");
  const code = inlineCode(prose).filter(
    (span) => PATH_CHARACTERS.test(span) && (REPOSITORY_DIRECTORY.test(span) || SKILL_DIRECTORY.test(span)),
  );

  return [...code, ...relativeLinks(prose)];
}

function pathExists(path: string, directories: ReadonlyArray<string>): boolean {
  return directories.some((directory) =>
    /[*{]/.test(path) ? globSync(path, { cwd: directory }).length > 0 : existsSync(join(directory, path)),
  );
}

function missingPaths(document: string, paths: Array<string>, directories: Array<string>): Array<string> {
  return paths.flatMap((path) => (pathExists(path, directories) ? [] : [`${document}: ${path}`]));
}

const instructionFiles = globSync(INSTRUCTION_FILES, { cwd: REPOSITORY_ROOT }).sort();
const skillFiles = globSync(SKILL_FILES, { cwd: REPOSITORY_ROOT }).sort();

const missing = [
  ...instructionFiles.flatMap((document) =>
    missingPaths(document, instructionPaths(readFileSync(join(REPOSITORY_ROOT, document), "utf8")), [
      REPOSITORY_ROOT,
      dirname(join(REPOSITORY_ROOT, document)),
    ]),
  ),
  ...skillFiles.flatMap((document) => {
    const skillRoot = join(REPOSITORY_ROOT, document.split("/").slice(0, 3).join("/"));

    return missingPaths(document, skillPaths(readFileSync(join(REPOSITORY_ROOT, document), "utf8")), [
      REPOSITORY_ROOT,
      dirname(join(REPOSITORY_ROOT, document)),
      skillRoot,
    ]);
  }),
];

if (missing.length > 0) {
  console.error(
    `These paths in agent-facing documents do not exist:\n${missing.map((line) => `  ${line}`).join("\n")}`,
  );
  process.exitCode = 1;
} else {
  console.log(`Every path in ${instructionFiles.length + skillFiles.length} agent-facing documents exists.`);
}
