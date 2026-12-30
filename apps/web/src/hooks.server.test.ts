import type { RouteId } from "$app/types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { handleError } from "./hooks.server";

type FailureLogProperties = {
  readonly error: { readonly type: string };
  readonly http: {
    readonly method: string;
    readonly route: string;
    readonly statusClass: string;
    readonly statusCode: number;
  };
};

const { errorLogMock } = vi.hoisted(() => ({
  errorLogMock: vi.fn<(message: string, properties: FailureLogProperties) => void>(),
}));

// Captures the records `handleError` logs instead of starting LogTape.
vi.mock("$lib/server/observability", () => ({
  initializeWebLogger: () => Promise.resolve(),
  webLogger: {
    error: (message: string, properties: () => FailureLogProperties) => errorLogMock(message, properties()),
  },
}));

function failedRequest(status: number, routeId: RouteId | null, message: string) {
  return {
    error: new Error("Rendering failed"),
    event: { request: new Request("http://localhost/reviews"), route: { id: routeId } },
    message,
    status,
  };
}

describe("handleError", () => {
  beforeEach(() => {
    errorLogMock.mockClear();
  });

  it("logs a server failure at error level and hides its details", async () => {
    await expect(handleError(failedRequest(500, "/", "Internal Error"))).resolves.toEqual({
      message: "Internal server error",
    });

    expect(errorLogMock.mock.calls).toEqual([
      [
        "web_request_failed",
        { error: { type: "Error" }, http: { method: "GET", route: "/", statusClass: "5xx", statusCode: 500 } },
      ],
    ]);
  });

  it("answers client errors such as an unmatched route or a page without actions with SvelteKit's message, unlogged", async () => {
    await expect(handleError(failedRequest(404, null, "Not Found"))).resolves.toEqual({ message: "Not Found" });
    await expect(handleError(failedRequest(405, "/", "Method Not Allowed"))).resolves.toEqual({
      message: "Method Not Allowed",
    });

    expect(errorLogMock).not.toHaveBeenCalled();
  });
});
