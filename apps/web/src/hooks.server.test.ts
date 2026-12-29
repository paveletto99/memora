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

function failedRequest(status: number, routeId: RouteId | null) {
  return {
    error: new Error("Rendering failed"),
    event: { request: new Request("http://localhost/reviews"), route: { id: routeId } },
    status,
  };
}

describe("handleError", () => {
  beforeEach(() => {
    errorLogMock.mockClear();
  });

  it("logs a server failure at error level", async () => {
    await expect(handleError(failedRequest(500, "/"))).resolves.toEqual({ message: "Internal server error" });

    expect(errorLogMock.mock.calls).toEqual([
      [
        "web_request_failed",
        { error: { type: "Error" }, http: { method: "GET", route: "/", statusClass: "5xx", statusCode: 500 } },
      ],
    ]);
  });

  it("does not log client errors such as an unmatched route or a page without actions", async () => {
    await handleError(failedRequest(404, null));
    await handleError(failedRequest(405, "/"));

    expect(errorLogMock).not.toHaveBeenCalled();
  });
});
