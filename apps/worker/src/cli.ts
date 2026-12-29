#!/usr/bin/env node

import path from "node:path";
import { pathToFileURL } from "node:url";
import { runMain } from "@memora/core/runtime";
import { config } from "dotenv";
import { workerCliProgram } from "./cliProgram.js";

const rootDir = path.resolve(import.meta.dirname, "../../../");

config({ quiet: true });
config({ path: path.join(rootDir, ".env"), quiet: true });

const isEntrypoint = typeof process.argv[1] === "string" && pathToFileURL(process.argv[1]).href === import.meta.url;

if (isEntrypoint) {
  runMain(workerCliProgram(process.argv.slice(2)));
}
