import { webConfigLayer } from "$lib/server/config";
import { executeGraphqlMutation } from "$lib/server/graphql-client";
import { toReviewActionResult } from "$lib/server/review-actions";
import { describe, expect, it } from "@effect/vitest";
import { ValidationError } from "@memora/core/domain";
import { fail } from "@sveltejs/kit";
import { Cause, Effect, Exit } from "effect";

const APPROVE_SKILL_MUTATION = "mutation ApproveSkill($id: ID!) { approveSkill(id: $id) { id status } }";

const withEndpoint = webConfigLayer({ MEMORA_WEB_GRAPHQL_ENDPOINT: "http://api.test/graphql" });

function approveSkill(fetch: typeof globalThis.fetch) {
  return toReviewActionResult(
    executeGraphqlMutation(fetch, APPROVE_SKILL_MUTATION, { id: "skill-1" }),
    "Review action completed.",
  );
}

function respondWith(response: () => Response): typeof globalThis.fetch {
  return async () => response();
}

const unreachableApi: typeof globalThis.fetch = () => Promise.reject(new TypeError("fetch failed"));

describe("toReviewActionResult", () => {
  it.effect("reports success with the action's message", () =>
    Effect.gen(function* () {
      const fetch = respondWith(() => Response.json({ data: { approveSkill: { id: "skill-1", status: "approved" } } }));

      expect(yield* approveSkill(fetch).pipe(Effect.provide(withEndpoint))).toStrictEqual({
        message: "Review action completed.",
        ok: true,
      });
    }),
  );

  it.effect("reports a non-2xx response with its status", () =>
    Effect.gen(function* () {
      const fetch = respondWith(() => new Response("upstream down", { status: 502 }));

      expect(yield* approveSkill(fetch).pipe(Effect.provide(withEndpoint))).toStrictEqual(
        fail(400, { error: "GraphQL request failed with HTTP 502.", ok: false }),
      );
    }),
  );

  it.effect("joins GraphQL error messages", () =>
    Effect.gen(function* () {
      const fetch = respondWith(() =>
        Response.json({
          data: null,
          errors: [{ message: "Skill skill-1 was not found." }, { message: "Caller is not a reviewer." }],
        }),
      );

      expect(yield* approveSkill(fetch).pipe(Effect.provide(withEndpoint))).toStrictEqual(
        fail(400, { error: "Skill skill-1 was not found.; Caller is not a reviewer.", ok: false }),
      );
    }),
  );

  it.effect("reports a response without data", () =>
    Effect.gen(function* () {
      const fetch = respondWith(() => Response.json({ data: null }));

      expect(yield* approveSkill(fetch).pipe(Effect.provide(withEndpoint))).toStrictEqual(
        fail(400, { error: "GraphQL response did not include data.", ok: false }),
      );
    }),
  );

  it.effect("reports a missing endpoint without calling fetch", () =>
    Effect.gen(function* () {
      let calls = 0;
      const fetch: typeof globalThis.fetch = async () => {
        calls += 1;
        return Response.json({ data: {} });
      };

      expect(yield* approveSkill(fetch).pipe(Effect.provide(webConfigLayer({})))).toStrictEqual(
        fail(400, { error: "MEMORA_WEB_GRAPHQL_ENDPOINT or MEMORA_GRAPHQL_ENDPOINT is not configured.", ok: false }),
      );
      expect(calls).toBe(0);
    }),
  );

  it.effect("reports an unreachable API with fetch's error message", () =>
    Effect.gen(function* () {
      expect(yield* approveSkill(unreachableApi).pipe(Effect.provide(withEndpoint))).toStrictEqual(
        fail(400, { error: "fetch failed", ok: false }),
      );
    }),
  );

  it.effect("reports validation failures with their message", () =>
    Effect.gen(function* () {
      const result = yield* toReviewActionResult(
        Effect.fail(new ValidationError({ message: "body is required." })),
        "Draft candidate saved.",
      );

      expect(result).toStrictEqual(fail(400, { error: "body is required.", ok: false }));
    }),
  );

  it.effect("leaves defects to fail the request", () =>
    Effect.gen(function* () {
      const exit = yield* Effect.exit(toReviewActionResult(Effect.die(new Error("bug")), "Review action completed."));

      expect(Exit.isFailure(exit) && Cause.hasDies(exit.cause)).toBe(true);
    }),
  );
});
