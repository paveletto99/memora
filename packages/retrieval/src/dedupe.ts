import { ValidationError } from "@memora/core/domain";
import { DEFAULT_MAX_CHUNKS_PER_MEMORY } from "./const.js";
import type { DeduplicateByMemoryOptions, HydratedRetrievalCandidate, MemoryDeduper } from "./types.js";

export function createMemoryDeduper(defaultOptions: DeduplicateByMemoryOptions = {}): MemoryDeduper {
  return {
    dedupeByMemory(
      candidates: ReadonlyArray<HydratedRetrievalCandidate>,
      options: DeduplicateByMemoryOptions = {},
    ): ReadonlyArray<HydratedRetrievalCandidate> {
      return dedupeByMemory(candidates, { ...defaultOptions, ...options });
    },
  };
}

export function dedupeByMemory(
  candidates: ReadonlyArray<HydratedRetrievalCandidate>,
  options: DeduplicateByMemoryOptions = {},
): ReadonlyArray<HydratedRetrievalCandidate> {
  const maxChunksPerMemory = normalizePositiveInteger(
    options.maxChunksPerMemory ?? DEFAULT_MAX_CHUNKS_PER_MEMORY,
    "maxChunksPerMemory",
  );
  const maxTotalChunks = normalizeOptionalPositiveInteger(options.maxTotalChunks, "maxTotalChunks");
  const countByMemoryId = new Map<string, number>();
  const deduped: Array<HydratedRetrievalCandidate> = [];

  for (const candidate of candidates) {
    assertNonEmptyString(candidate.memory.id, "candidate.memory.id");

    if (maxTotalChunks !== undefined && deduped.length >= maxTotalChunks) {
      break;
    }

    const count = countByMemoryId.get(candidate.memory.id) ?? 0;
    if (count >= maxChunksPerMemory) {
      continue;
    }

    countByMemoryId.set(candidate.memory.id, count + 1);
    deduped.push(candidate);
  }

  return deduped;
}

function normalizeOptionalPositiveInteger(value: number | undefined, fieldName: string): number | undefined {
  if (value === undefined) {
    return undefined;
  }

  return normalizePositiveInteger(value, fieldName);
}

function normalizePositiveInteger(value: number, fieldName: string): number {
  if (!Number.isInteger(value) || value <= 0) {
    throw new ValidationError({ message: `${fieldName} must be a positive integer.` });
  }

  return value;
}

function assertNonEmptyString(value: string, fieldName: string): void {
  if (value.trim().length === 0) {
    throw new ValidationError({ message: `${fieldName} must be a non-empty string.` });
  }
}
