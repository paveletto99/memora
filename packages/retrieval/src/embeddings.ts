import { ValidationError } from "@memora/core/domain";
import { DEFAULT_DENSE_EMBEDDING_MODEL, TOKEN_PATTERN } from "./const.js";
import type { DenseEmbeddingProvider, DenseEmbeddingRequest } from "./types.js";

export const DEFAULT_DETERMINISTIC_EMBEDDING_DIMENSIONS = 1536;

export type DeterministicEmbeddingProviderOptions = {
  dimensions?: number;
};

export function createDeterministicEmbeddingProvider(
  options: DeterministicEmbeddingProviderOptions = {},
): DenseEmbeddingProvider {
  const dimensions = normalizeDimensions(options.dimensions ?? DEFAULT_DETERMINISTIC_EMBEDDING_DIMENSIONS);

  return {
    embedQuery(input: DenseEmbeddingRequest): Float32Array {
      assertNonEmptyString(input.query, "query");
      assertNonEmptyString(input.embeddingModel, "embeddingModel");

      return embedTextDeterministically(input.query, { dimensions });
    },
  };
}

export function embedTextDeterministically(
  text: string,
  options: DeterministicEmbeddingProviderOptions = {},
): Float32Array {
  assertNonEmptyString(text, "text");

  const dimensions = normalizeDimensions(options.dimensions ?? DEFAULT_DETERMINISTIC_EMBEDDING_DIMENSIONS);
  const embedding = new Float32Array(dimensions);
  const tokens = tokenize(text);
  const weightedTokens = tokens.length > 0 ? tokens : [text.trim().toLowerCase()];

  for (const token of weightedTokens) {
    const tokenHash = stableHash(token);
    const dimension = tokenHash % dimensions;
    const sign = stableHash(`${token}:sign`) % 2 === 0 ? 1 : -1;

    embedding[dimension] += sign;
  }

  normalizeEmbeddingInPlace(embedding);

  return embedding;
}

export function createDefaultDenseEmbeddingProvider(): DenseEmbeddingProvider {
  return createDeterministicEmbeddingProvider();
}

export function getDefaultDenseEmbeddingModel(): string {
  return DEFAULT_DENSE_EMBEDDING_MODEL;
}

function tokenize(value: string): Array<string> {
  return (value.toLowerCase().match(TOKEN_PATTERN) ?? []).filter((token) => token.length > 0);
}

function stableHash(value: string): number {
  let hash = 2_166_136_261;

  for (const character of value) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16_777_619);
  }

  return hash >>> 0;
}

function normalizeEmbeddingInPlace(embedding: Float32Array): void {
  let squaredSum = 0;

  for (const value of embedding) {
    squaredSum += value * value;
  }

  if (squaredSum === 0) {
    return;
  }

  const magnitude = Math.sqrt(squaredSum);

  for (let index = 0; index < embedding.length; index += 1) {
    embedding[index] = Number((embedding[index] / magnitude).toFixed(6));
  }
}

function normalizeDimensions(value: number): number {
  if (!Number.isInteger(value) || value <= 0) {
    throw new ValidationError({ message: "dimensions must be a positive integer." });
  }

  return value;
}

function assertNonEmptyString(value: string, fieldName: string): void {
  if (value.trim().length === 0) {
    throw new ValidationError({ message: `${fieldName} must be a non-empty string.` });
  }
}
