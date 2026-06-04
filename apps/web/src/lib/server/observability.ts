import { env } from "$env/dynamic/private";
import { getLogger, initializeLogger } from "@memora/core/logger";

const WEB_SERVICE_NAME = "memora-web";

let loggerInitialized = false;
let loggerInitializationPromise: Promise<void> | undefined;

export const webLogger = getLogger(["web", "server"]);

export async function initializeWebLogger(): Promise<void> {
  if (loggerInitialized) {
    return;
  }

  if (!loggerInitializationPromise) {
    loggerInitializationPromise = initializeLogger({ serviceName: resolveWebServiceName() }).then(() => {
      loggerInitialized = true;
    });
  }

  await loggerInitializationPromise;
}

function resolveWebServiceName(): string {
  return env.MEMORA_WEB_SERVICE_NAME?.trim() || env.OTEL_SERVICE_NAME?.trim() || WEB_SERVICE_NAME;
}
