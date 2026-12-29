import { ValidationError } from "@memora/core/domain";
import { DEFAULT_HYDRATION_LIMIT } from "./const.js";
import type {
  CandidateHydrationDependencies,
  CandidateHydrator,
  FusedSearchHit,
  HydratedRetrievalCandidate,
} from "./types.js";

export function createCandidateHydrator(dependencies: CandidateHydrationDependencies): CandidateHydrator {
  return {
    async hydrateCandidates(
      input: ReadonlyArray<FusedSearchHit>,
      options?: { limit?: number },
    ): Promise<ReadonlyArray<HydratedRetrievalCandidate>> {
      return hydrateCandidates(input, dependencies, options);
    },
  };
}

export async function hydrateCandidates(
  input: ReadonlyArray<FusedSearchHit>,
  dependencies: CandidateHydrationDependencies,
  options: { limit?: number } = {},
): Promise<ReadonlyArray<HydratedRetrievalCandidate>> {
  const limit = normalizePositiveInteger(options.limit ?? DEFAULT_HYDRATION_LIMIT, "limit");
  const memoryCache = new Map<
    string,
    Awaited<ReturnType<CandidateHydrationDependencies["memories"]["getMemoryById"]>>
  >();
  const chunkCache = new Map<
    string,
    Awaited<ReturnType<CandidateHydrationDependencies["chunks"]["listMemoryChunksByMemoryId"]>>
  >();
  const hydrated: Array<HydratedRetrievalCandidate> = [];

  for (const hit of input.slice(0, limit)) {
    const memoryId = hit.memoryId;
    const chunkId = hit.chunkId ?? hit.id;

    assertNonEmptyString(chunkId, "hit.chunkId");
    if (!memoryId) {
      throw new ValidationError({ message: "Fused search hit must include memoryId before hydration." });
    }
    assertNonEmptyString(memoryId, "hit.memoryId");

    const memory = await getMemory(memoryId, dependencies, memoryCache);
    if (!memory) {
      continue;
    }

    const chunks = await getChunks(memoryId, dependencies, chunkCache);
    const chunk = chunks.find((candidateChunk) => candidateChunk.id === chunkId);
    if (!chunk) {
      continue;
    }

    hydrated.push({
      chunkId,
      memory,
      relevantExcerpt: chunk.chunkText,
      retrievalSignals: {
        denseRank: hit.denseRank,
        denseScore: hit.denseScore,
        lexicalRank: hit.lexicalRank,
        lexicalScore: hit.lexicalScore,
        rrfScore: hit.score,
      },
    });
  }

  return hydrated;
}

async function getMemory(
  memoryId: string,
  dependencies: CandidateHydrationDependencies,
  cache: Map<string, Awaited<ReturnType<CandidateHydrationDependencies["memories"]["getMemoryById"]>>>,
): Promise<Awaited<ReturnType<CandidateHydrationDependencies["memories"]["getMemoryById"]>>> {
  if (cache.has(memoryId)) {
    return cache.get(memoryId) ?? null;
  }

  const memory = await dependencies.memories.getMemoryById(memoryId);
  cache.set(memoryId, memory);

  return memory;
}

async function getChunks(
  memoryId: string,
  dependencies: CandidateHydrationDependencies,
  cache: Map<string, Awaited<ReturnType<CandidateHydrationDependencies["chunks"]["listMemoryChunksByMemoryId"]>>>,
): Promise<Awaited<ReturnType<CandidateHydrationDependencies["chunks"]["listMemoryChunksByMemoryId"]>>> {
  if (cache.has(memoryId)) {
    return cache.get(memoryId) ?? [];
  }

  const chunks = await dependencies.chunks.listMemoryChunksByMemoryId({ memoryId });
  cache.set(memoryId, chunks);

  return chunks;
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
