import { WebConfig } from "$lib/server/config";
import { webRuntime } from "$lib/server/runtime";
import { getLogger, initializeLogger } from "@memora/core/logger";

let loggerInitialized = false;
let loggerInitializationPromise: Promise<void> | undefined;

export const webLogger = getLogger(["web", "server"]);

export async function initializeWebLogger(): Promise<void> {
  if (loggerInitialized) {
    return;
  }

  if (!loggerInitializationPromise) {
    loggerInitializationPromise = webRuntime
      .runPromise(WebConfig)
      .then(({ serviceName }) => initializeLogger({ serviceName }))
      .then(() => {
        loggerInitialized = true;
      });
  }

  await loggerInitializationPromise;
}
