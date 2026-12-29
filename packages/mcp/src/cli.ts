#!/usr/bin/env node

import path from "node:path";
import { runMain } from "@memora/core/runtime";
import { config } from "dotenv";
import { mcpCliProgram } from "./cliProgram.js";

const rootDir = path.resolve(import.meta.dirname, "../../../");

// quiet: dotenv otherwise prints a banner on stdout, which the stdio transport reserves for JSON-RPC.
config({ quiet: true });
config({ path: path.join(rootDir, ".env"), quiet: true });

runMain(mcpCliProgram(process.argv.slice(2)));
