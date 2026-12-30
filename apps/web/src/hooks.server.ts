import { initializeWebLogger, webLogger } from "$lib/server/observability";
import type { Handle, HandleServerError, RequestEvent } from "@sveltejs/kit";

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

/** What `handleError` reads of a failed request. */
type FailedRequest = {
  readonly error: unknown;
  readonly event: Pick<RequestEvent, "request" | "route">;
  /** SvelteKit's text for the status: "Not Found" for a 404, "Internal Error" for an unexpected error. */
  readonly message: string;
  readonly status: number;
};

export const handleError = (async ({ error, event, message, status }: FailedRequest) => {
  // SvelteKit also reports client errors here, such as 404 for an unmatched route or 405 for a page
  // without actions. Those are not server failures, and `handle` already logs them with their status.
  if (status < 500) {
    return { message };
  }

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
}) satisfies HandleServerError;

function toStatusClass(statusCode: number): string {
  if (statusCode >= 100 && statusCode < 600) {
    return `${Math.trunc(statusCode / 100)}xx`;
  }

  return "unknown";
}
