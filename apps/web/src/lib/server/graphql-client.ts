import { WebConfig } from "$lib/server/config";
import { Effect, Option, Predicate, Schema } from "effect";
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import type { HttpClientError } from "effect/http";

export class GraphqlEndpointNotConfiguredError extends Schema.TaggedError<GraphqlEndpointNotConfiguredError>()(
  "GraphqlEndpointNotConfiguredError",
  { message: Schema.String },
) {}

/** The request did not produce a response, for example because the API is unreachable. */
export class GraphqlTransportError extends Schema.TaggedError<GraphqlTransportError>()("GraphqlTransportError", {
  cause: Schema.Defect(),
  message: Schema.String,
}) {}

export class GraphqlHttpStatusError extends Schema.TaggedError<GraphqlHttpStatusError>()("GraphqlHttpStatusError", {
  message: Schema.String,
  status: Schema.Number,
}) {}

/** The API answered with GraphQL `errors`; the message joins them. */
export class GraphqlResponseError extends Schema.TaggedError<GraphqlResponseError>()("GraphqlResponseError", {
  message: Schema.String,
}) {}

export class GraphqlMissingDataError extends Schema.TaggedError<GraphqlMissingDataError>()("GraphqlMissingDataError", {
  message: Schema.String,
}) {}

/** The response body is not JSON, or does not match the GraphQL envelope or the query's data. */
export class GraphqlDecodeError extends Schema.TaggedError<GraphqlDecodeError>()("GraphqlDecodeError", {
  message: Schema.String,
}) {}

export type GraphqlError =
  | GraphqlEndpointNotConfiguredError
  | GraphqlTransportError
  | GraphqlHttpStatusError
  | GraphqlResponseError
  | GraphqlMissingDataError
  | GraphqlDecodeError;

/** Operation variables as JSON.stringify sends them: properties whose value is `undefined` are left out. */
export type GraphqlVariables = { readonly [name: string]: GraphqlVariableValue | undefined };

export type GraphqlVariableValue =
  | null
  | boolean
  | number
  | string
  | ReadonlyArray<GraphqlVariableValue>
  | GraphqlVariables;

export type GraphqlRequest<A> = {
  /** Schema for the response's `data`. */
  readonly data: Schema.Decoder<A>;
  /** SvelteKit's event `fetch`. */
  readonly fetch: typeof globalThis.fetch;
  readonly query: string;
  readonly variables: GraphqlVariables;
};

const GraphqlEnvelope = Schema.Struct({
  data: Schema.optionalKey(Schema.Unknown),
  errors: Schema.optionalKey(Schema.NullOr(Schema.Array(Schema.Struct({ message: Schema.String })))),
});

/** Posts a GraphQL operation to the configured endpoint and decodes the response's `data`. */
export function requestGraphql<A>(request: GraphqlRequest<A>): Effect.Effect<A, GraphqlError, WebConfig> {
  return Effect.gen(function* () {
    const { graphqlEndpoint } = yield* WebConfig;

    if (Option.isNone(graphqlEndpoint)) {
      return yield* new GraphqlEndpointNotConfiguredError({
        message: "MEMORA_WEB_GRAPHQL_ENDPOINT or MEMORA_GRAPHQL_ENDPOINT is not configured.",
      });
    }

    const client = yield* HttpClient.HttpClient;
    const response = yield* client
      .execute(
        HttpClientRequest.post(graphqlEndpoint.value).pipe(
          HttpClientRequest.bodyJsonUnsafe({ query: request.query, variables: request.variables }),
        ),
      )
      .pipe(Effect.mapError((error) => new GraphqlTransportError({ cause: error, message: reasonMessage(error) })));

    if (response.status < 200 || response.status >= 300) {
      return yield* new GraphqlHttpStatusError({
        message: `GraphQL request failed with HTTP ${response.status}.`,
        status: response.status,
      });
    }

    const envelope = yield* HttpClientResponse.schemaBodyJson(GraphqlEnvelope)(response).pipe(
      Effect.mapError(
        (error) =>
          new GraphqlDecodeError({
            message:
              error._tag === "SchemaError"
                ? `GraphQL response is not a GraphQL result: ${error.message}`
                : `GraphQL response is not JSON: ${reasonMessage(error)}`,
          }),
      ),
    );

    if (envelope.errors && envelope.errors.length > 0) {
      return yield* new GraphqlResponseError({ message: envelope.errors.map((error) => error.message).join("; ") });
    }

    if (Predicate.isNullish(envelope.data)) {
      return yield* new GraphqlMissingDataError({ message: "GraphQL response did not include data." });
    }

    return yield* Schema.decodeUnknownEffect(request.data)(envelope.data).pipe(
      Effect.mapError(
        (error) =>
          new GraphqlDecodeError({ message: `GraphQL response data does not match the query: ${error.message}` }),
      ),
    );
  }).pipe(
    Effect.provide(FetchHttpClient.layer),
    Effect.provideService(FetchHttpClient.Fetch, request.fetch),
    // The web server exports no spans, so propagating its trace context would give the API's spans
    // parents that are never recorded.
    Effect.provideService(HttpClient.TracerPropagationEnabled, false),
  );
}

/** Runs a mutation whose result the caller does not read, so only the envelope is decoded. */
export function executeGraphqlMutation(
  fetch: typeof globalThis.fetch,
  query: string,
  variables: GraphqlVariables,
): Effect.Effect<unknown, GraphqlError, WebConfig> {
  return requestGraphql({ data: Schema.Unknown, fetch, query, variables });
}

// The underlying fetch or JSON.parse error carries the useful message ("fetch failed", "Unexpected
// token ..."); HttpClientError's own message only names the request.
function reasonMessage(error: HttpClientError.HttpClientError): string {
  const cause = error.reason.cause;
  return Predicate.isError(cause) ? cause.message : error.message;
}
