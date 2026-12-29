import type { GraphqlError } from "$lib/server/graphql-client";
import type { ValidationError } from "@memora/core/domain";
import { fail } from "@sveltejs/kit";
import { Effect } from "effect";

/** Expected failures of a form action; the page shows the failure's message to the reviewer. */
export type ReviewActionError = GraphqlError | ValidationError;

/**
 * Converts a form action's effect into the result SvelteKit hands to the page: `{ message, ok: true }`
 * on success, `fail(400, { error, ok: false })` with the failure's message otherwise. Defects still
 * fail the request, so SvelteKit answers 500 and reports them through `handleError`.
 */
export function toReviewActionResult<R>(effect: Effect.Effect<unknown, ReviewActionError, R>, message: string) {
  return effect.pipe(
    Effect.match({
      onFailure: (error) => fail(400, { error: error.message, ok: false }),
      onSuccess: () => ({ message, ok: true }),
    }),
  );
}
