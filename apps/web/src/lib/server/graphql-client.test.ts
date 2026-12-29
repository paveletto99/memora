import { webConfigLayer } from "$lib/server/config";
import { requestGraphql } from "$lib/server/graphql-client";
import { describe, expect, it } from "@effect/vitest";
import { Effect, Schema } from "effect";

const QUERY = "query Skill($id: ID!) { skill(id: $id) { id } }";

const withEndpoint = webConfigLayer({ MEMORA_WEB_GRAPHQL_ENDPOINT: "http://api.test/graphql" });

function recordingFetch(respond: () => Response) {
  const requests: Array<Request> = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    requests.push(new Request(input, init));
    return respond();
  };

  return { fetch, requests };
}

function requestSkill(respond: () => Response) {
  return requestGraphql({
    data: Schema.Struct({ skill: Schema.Struct({ id: Schema.String }) }),
    fetch: recordingFetch(respond).fetch,
    query: QUERY,
    variables: { id: "skill-1" },
  }).pipe(Effect.provide(withEndpoint));
}

describe("requestGraphql", () => {
  it.effect("posts the operation as JSON through the given fetch and decodes data", () =>
    Effect.gen(function* () {
      const { fetch, requests } = recordingFetch(() => Response.json({ data: { skill: { id: "skill-1" } } }));
      const data = yield* requestGraphql({
        data: Schema.Struct({ skill: Schema.Struct({ id: Schema.String }) }),
        fetch,
        query: QUERY,
        variables: { id: "skill-1" },
      }).pipe(Effect.provide(withEndpoint));

      expect(data).toEqual({ skill: { id: "skill-1" } });
      expect(requests.map((request) => `${request.method} ${request.url}`)).toEqual(["POST http://api.test/graphql"]);
      expect(requests.map((request) => request.headers.get("content-type"))).toEqual(["application/json"]);
      // The web exports no spans, so it must not hand the API trace parents that are never recorded.
      expect(requests.some((request) => request.headers.has("traceparent") || request.headers.has("b3"))).toBe(false);
      expect(yield* Effect.promise(() => Promise.all(requests.map((request) => request.json())))).toEqual([
        { query: QUERY, variables: { id: "skill-1" } },
      ]);
    }),
  );

  it.effect("names the body when it is not JSON", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(requestSkill(() => new Response("<html>Bad gateway</html>")));

      expect(error._tag).toBe("GraphqlDecodeError");
      expect(error.message).toMatch(/^GraphQL response is not JSON: /);
    }),
  );

  it.effect("names the envelope field that does not match", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(requestSkill(() => Response.json({ errors: [{ message: 42 }] })));

      expect(error._tag).toBe("GraphqlDecodeError");
      expect(error.message).toBe(
        'GraphQL response is not a GraphQL result: Expected string\n  at ["errors"][0]["message"]',
      );
    }),
  );

  it.effect("names the data field that does not match the query", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(requestSkill(() => Response.json({ data: { skill: { id: null } } })));

      expect(error._tag).toBe("GraphqlDecodeError");
      expect(error.message).toBe(
        'GraphQL response data does not match the query: Expected string\n  at ["skill"]["id"]',
      );
    }),
  );
});
