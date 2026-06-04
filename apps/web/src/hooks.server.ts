import { initializeWebLogger, webLogger } from "$lib/server/observability";
import type { Handle, HandleServerError } from "@sveltejs/kit";

export const handle: Handle = async ({ event, resolve }) => {
  await initializeWebLogger();

  const startedAt = performance.now();
  const response = await resolve(event);
  const durationMs = Math.round(performance.now() - startedAt);

  webLogger.info("web_request_completed", () => ({
    durationMs,
    http: {
      method: event.request.method,
      route: event.route.id ?? "unmatched",
      statusCode: response.status,
      statusClass: toStatusClass(response.status),
    },
  }));

  return response;
};

export const handleError: HandleServerError = async ({ error, event, status }) => {
  await initializeWebLogger();

  webLogger.error("web_request_failed", () => ({
    error: {
      type: error instanceof Error ? error.name : "_OTHER",
    },
    http: {
      method: event.request.method,
      route: event.route.id ?? "unmatched",
      statusCode: status,
      statusClass: toStatusClass(status),
    },
  }));

  return {
    message: "Internal server error",
  };
};

function toStatusClass(statusCode: number): string {
  if (statusCode >= 100 && statusCode < 600) {
    return `${Math.trunc(statusCode / 100)}xx`;
  }

  return "unknown";
}
