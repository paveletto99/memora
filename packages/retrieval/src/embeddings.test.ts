import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import type { Layer } from "effect";
import {
  createDefaultDenseEmbeddingProvider,
  createDeterministicEmbeddingProvider,
  DEFAULT_DETERMINISTIC_EMBEDDING_DIMENSIONS,
  defaultEmbeddingProviderLayer,
  deterministicEmbeddingProviderLayer,
  EmbeddingProvider,
  embeddingProviderLayer,
  embedTextDeterministically,
} from "./embeddings.js";
import type { DenseEmbeddingProvider, DenseEmbeddingRequest } from "./types.js";

const REQUEST: DenseEmbeddingRequest = {
  embeddingModel: "deterministic-test",
  query: "retrieve approved team memory",
};
const PROVIDER_FAILURE = new Error("embedding model unavailable");

describe("createDeterministicEmbeddingProvider", () => {
  it("returns stable normalized embeddings for the same query", async () => {
    const provider = createDeterministicEmbeddingProvider({ dimensions: 16 });

    const firstEmbedding = await provider.embedQuery({
      embeddingModel: "deterministic-test",
      query: "retrieve approved team memory",
    });
    const secondEmbedding = await provider.embedQuery({
      embeddingModel: "deterministic-test",
      query: "retrieve approved team memory",
    });
    const differentEmbedding = embedTextDeterministically("store raw artifacts separately", { dimensions: 16 });

    expect([...firstEmbedding]).toEqual([...secondEmbedding]);
    expect([...firstEmbedding]).not.toEqual([...differentEmbedding]);
    expect(Math.hypot(...firstEmbedding)).toBeCloseTo(1, 5);
  });
});

describe("EmbeddingProvider", () => {
  it.effect("defaults to the deterministic provider at its default dimensions", () =>
    Effect.gen(function* () {
      const embedding = yield* embed(defaultEmbeddingProviderLayer, REQUEST);
      const expected = yield* embedWithPort(createDefaultDenseEmbeddingProvider(), REQUEST);

      expect(embedding).toHaveLength(DEFAULT_DETERMINISTIC_EMBEDDING_DIMENSIONS);
      expect([...embedding]).toEqual([...expected]);
    }),
  );

  it.effect("embeds like createDeterministicEmbeddingProvider at the configured dimensions", () =>
    Effect.gen(function* () {
      const embedding = yield* embed(deterministicEmbeddingProviderLayer({ dimensions: 16 }), REQUEST);
      const expected = yield* embedWithPort(createDeterministicEmbeddingProvider({ dimensions: 16 }), REQUEST);

      expect(embedding).toHaveLength(16);
      expect([...embedding]).toEqual([...expected]);
    }),
  );

  it.effect.each<{ input: DenseEmbeddingRequest; message: string }>([
    { input: { ...REQUEST, query: "  " }, message: "query must be a non-empty string." },
    { input: { ...REQUEST, embeddingModel: "" }, message: "embeddingModel must be a non-empty string." },
  ])("fails with ValidationError for an invalid request: $message", ({ input, message }) =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(embed(defaultEmbeddingProviderLayer, input));

      expect(error).toMatchObject({ _tag: "ValidationError", message });
    }),
  );

  it.effect.each([0, -16, 2.5])("fails to build the deterministic layer with %s dimensions", (dimensions) =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(embed(deterministicEmbeddingProviderLayer({ dimensions }), REQUEST));

      expect(error).toMatchObject({ _tag: "ValidationError", message: "dimensions must be a positive integer." });
    }),
  );

  it.effect("serves a Promise-based provider unchanged", () =>
    Effect.gen(function* () {
      const embedding = yield* embed(embeddingProviderLayer({ embedQuery: async () => [0.6, 0.8] }), REQUEST);

      expect(embedding).toEqual([0.6, 0.8]);
    }),
  );

  it.effect.each<{ outcome: string; provider: DenseEmbeddingProvider }>([
    { outcome: "rejects", provider: { embedQuery: () => Promise.reject(PROVIDER_FAILURE) } },
    { outcome: "throws", provider: { embedQuery: throwProviderFailure } },
  ])("fails with RetrievalError at the embedding stage when the provider $outcome", ({ provider }) =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(embed(embeddingProviderLayer(provider), REQUEST));

      expect(error).toMatchObject({
        _tag: "RetrievalError",
        message: "Retrieval stage embedding failed.",
        stage: "embedding",
      });
      expect(error.cause).toBe(PROVIDER_FAILURE);
    }),
  );
});

function embed<E>(layer: Layer.Layer<EmbeddingProvider, E>, input: DenseEmbeddingRequest) {
  return Effect.gen(function* () {
    const embeddingProvider = yield* EmbeddingProvider;

    return yield* embeddingProvider.embedQuery(input);
  }).pipe(Effect.provide(layer));
}

function embedWithPort(provider: DenseEmbeddingProvider, input: DenseEmbeddingRequest) {
  return Effect.promise(() => Promise.resolve(provider.embedQuery(input)));
}

function throwProviderFailure(): never {
  throw PROVIDER_FAILURE;
}
