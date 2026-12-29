#!/usr/bin/env node

import path from "node:path";
import { runMain } from "@memora/core/runtime";
import { config } from "dotenv";
import { dbCliProgram } from "./cliProgram.js";

const rootDir = path.resolve(import.meta.dirname, "../../../");

config(); // Try current directory first
config({ path: path.join(rootDir, ".env") }); // Also try root directory (fallback for shared values)

runMain(dbCliProgram(process.argv.slice(2)));
