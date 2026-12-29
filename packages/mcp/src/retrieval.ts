import { createRetrievalContextBuilder } from "@memora/context";
import { getLogger } from "@memora/core/logger";
import type { MemoryRepository, PersistedMemory } from "@memora/db";
import {
  createCandidateHydrator,
  createDefaultDenseEmbeddingProvider,
  createDenseRetriever,
  createLexicalRetriever,
  createMemoryDeduper,
  createQueryAnalyzer,
  createRankFusionEngine,
  createRetrievalWeightChooser,
  createRuleBasedReranker,
  detectConflicts,
  memoryRetrievalLayer,
} from "@memora/retrieval";
import type {
  DenseEmbeddingProvider,
  DenseMemoryChunkVectorSearchRepository,
  HydratedRetrievalCandidate,
  MemoryRetrieval,
  RetrievalCandidateFilter,
  RetrievalCandidateFilterInput,
  RetrievalCandidateFilterResult,
  Memory as RetrievalMemory,
  RetrievalTraceRecorder,
  RetrievalTraceRecorderInput,
} from "@memora/retrieval";
import type { ContextPacket } from "@memora/schemas/mcp";
import { Result } from "effect";
import type { Layer } from "effect";
import { MEMORY_SCAN_LIMIT, parseUpdatedAfter, supersededMemoryIds } from "./tools.js";
import type { McpRepositories } from "./tools.js";

const retrievalTraceLogger = getLogger(["runtime", "retrieval_trace"]);

export type RetrievalTrace = {
  denseResultIds: Array<string>;
  finalMemoryIds: Array<string>;
  fusedResultIds: Array<string>;
  lexicalResultIds: Array<string>;
  omitted: ContextPacket["omitted"];
  projectIds?: Array<string>;
  query: string;
  teamId: string;
  timestamp: string;
  userId: string;
};

export type McpMemoryRetrievalOptions = {
  readonly embeddingProvider?: DenseEmbeddingProvider;
  readonly logRetrievalTrace?: (trace: RetrievalTrace) => void;
  readonly now: () => Date;
};

/**
 * MemoryRetrieval over the MCP repositories. The ports stay synchronous adapters: the candidate
 * filter applies the MCP scope, status, expiry, supersession, and freshness rules, and the trace
 * recorder stores every retrieval trace and logs it.
 */
export function mcpMemoryRetrievalLayer(
  repositories: McpRepositories,
  options: McpMemoryRetrievalOptions,
): Layer.Layer<MemoryRetrieval> {
  const vectorRepository = repositories.memoryChunkVectors ?? createEmptyVectorSearchRepository();

  return memoryRetrievalLayer({
    candidateFilter: createMcpRetrievalCandidateFilter(repositories, options.now),
    conflictDetector: {
      detectConflicts(memories, overrides = {}) {
        return detectConflicts(memories, {
          now: options.now().toISOString(),
          ...overrides,
        });
      },
    },
    contextBuilder: createRetrievalContextBuilder(),
    deduper: createMemoryDeduper(),
    denseRetriever: createDenseRetriever(
      vectorRepository,
      options.embeddingProvider ?? createDefaultDenseEmbeddingProvider(),
    ),
    fusionEngine: createRankFusionEngine(),
    hydrator: createCandidateHydrator({
      chunks: repositories.memoryChunks,
      memories: createRetrievalMemoryRepositoryAdapter(repositories.memories),
    }),
    lexicalRetriever: createLexicalRetriever(repositories.memoryChunks),
    queryAnalyzer: createQueryAnalyzer(),
    reranker: createRuleBasedReranker(),
    traceRecorder: createMcpRetrievalTraceRecorder(repositories, {
      logRetrievalTrace: options.logRetrievalTrace ?? logRetrievalTrace,
      now: options.now,
    }),
    weightChooser: createRetrievalWeightChooser(),
  });
}

function createRetrievalMemoryRepositoryAdapter(memoryRepository: MemoryRepository): {
  getMemoryById(id: string): RetrievalMemory | null;
} {
  return {
    getMemoryById(id: string): RetrievalMemory | null {
      const memory = memoryRepository.getMemoryById(id);
      return memory ? toRetrievalMemory(memory) : null;
    },
  };
}

function createMcpRetrievalCandidateFilter(repositories: McpRepositories, now: () => Date): RetrievalCandidateFilter {
  return {
    filterCandidates(
      candidates: ReadonlyArray<HydratedRetrievalCandidate>,
      input: RetrievalCandidateFilterInput,
    ): RetrievalCandidateFilterResult {
      const currentTime = now();
      const updatedAfter = Result.getOrThrow(parseUpdatedAfter(input.updatedAfter));
      const supersededIds = supersededMemoryIds(
        repositories.memories.listMemories({
          limit: MEMORY_SCAN_LIMIT,
          teamId: input.scope.teamId,
        }),
      );
      const omitted: ContextPacket["omitted"] = {
        duplicate: 0,
        lowScore: 0,
        stale: 0,
        unauthorized: 0,
      };
      const filtered: Array<HydratedRetrievalCandidate> = [];

      for (const candidate of candidates) {
        const memory = candidate.memory;

        if (!isRetrievalMemoryVisibleToScope(memory, input.scope)) {
          omitted.unauthorized += 1;
          continue;
        }

        if (input.memoryTypes && input.memoryTypes.length > 0 && !input.memoryTypes.includes(memory.type)) {
          omitted.lowScore += 1;
          continue;
        }

        if (memory.status === "draft" || memory.status === "rejected") {
          omitted.unauthorized += 1;
          continue;
        }

        if (memory.status === "deprecated" && input.includeDeprecated !== true) {
          omitted.stale += 1;
          continue;
        }

        if (isRetrievalMemoryExpired(memory, currentTime) || supersededIds.has(memory.id)) {
          omitted.stale += 1;
          continue;
        }

        if (updatedAfter && isBeforeTimestamp(memory.updatedAt, updatedAfter)) {
          omitted.stale += 1;
          continue;
        }

        filtered.push(candidate);
      }

      return {
        candidates: filtered,
        omitted,
      };
    },
  };
}

function createMcpRetrievalTraceRecorder(
  repositories: McpRepositories,
  options: {
    logRetrievalTrace: (trace: RetrievalTrace) => void;
    now: () => Date;
  },
): RetrievalTraceRecorder {
  return {
    recordRetrievalTrace(input: RetrievalTraceRecorderInput): void {
      const timestamp = options.now().toISOString();
      const userId = input.scope.userId ?? "unknown-user";
      const trace: RetrievalTrace = {
        denseResultIds: input.diagnostics.denseResultIds,
        finalMemoryIds: input.result.memories.map((memory) => memory.memoryId),
        fusedResultIds: input.diagnostics.fusedResultIds,
        lexicalResultIds: input.diagnostics.lexicalResultIds,
        omitted: input.result.omitted,
        projectIds: input.scope.projectIds,
        query: input.query,
        teamId: input.scope.teamId,
        timestamp,
        userId,
      };

      repositories.retrievalTraces?.createRetrievalTrace({
        callerUserId: userId,
        createdAt: timestamp,
        denseResultIds: trace.denseResultIds,
        finalMemoryIds: trace.finalMemoryIds,
        fusedResultIds: trace.fusedResultIds,
        id: crypto.randomUUID(),
        lexicalResultIds: trace.lexicalResultIds,
        metadata: {
          denseResultCount: trace.denseResultIds.length,
          denseWeight: input.weights.dense,
          exactnessScore: input.features.exactnessScore,
          finalMemoryCount: trace.finalMemoryIds.length,
          fusedResultCount: trace.fusedResultIds.length,
          intent: input.features.intent,
          lexicalResultCount: trace.lexicalResultIds.length,
          lexicalWeight: input.weights.lexical,
          semanticScore: input.features.semanticScore,
        },
        omitted: trace.omitted,
        projectIds: trace.projectIds,
        query: trace.query,
        teamId: trace.teamId,
      });
      options.logRetrievalTrace(trace);
    },
  };
}

function logRetrievalTrace(trace: RetrievalTrace): void {
  retrievalTraceLogger.info("retrieval_trace", () => trace);
}

function createEmptyVectorSearchRepository(): DenseMemoryChunkVectorSearchRepository {
  return {
    searchMemoryChunksVector(): [] {
      return [];
    },
  };
}

function toRetrievalMemory(memory: PersistedMemory): RetrievalMemory {
  return {
    body: memory.body,
    confidence: memory.confidence ?? "medium",
    createdAt: memory.createdAt,
    createdBy: memory.createdBy,
    expiresAt: memory.expiresAt,
    id: memory.id,
    projectId: memory.projectId,
    sourceArtifactId: memory.sourceArtifactId,
    sourceSpan: memory.sourceSpan,
    status: memory.status,
    summary: memory.summary,
    supersedesMemoryId: memory.supersedesMemoryId,
    tags: [],
    teamId: memory.teamId,
    title: memory.title,
    type: memory.type,
    updatedAt: memory.updatedAt,
    visibility: memory.visibility,
  };
}

function isBeforeTimestamp(value: string, threshold: Date): boolean {
  const candidateDate = new Date(value);
  return !Number.isNaN(candidateDate.valueOf()) && candidateDate < threshold;
}

function isRetrievalMemoryVisibleToScope(
  memory: RetrievalMemory,
  scope: RetrievalCandidateFilterInput["scope"],
): boolean {
  if (scope.teamId !== memory.teamId) {
    return false;
  }

  if (
    memory.projectId &&
    scope.projectIds &&
    scope.projectIds.length > 0 &&
    !scope.projectIds.includes(memory.projectId)
  ) {
    return false;
  }

  if (memory.visibility === "private" && memory.createdBy !== scope.userId) {
    return false;
  }

  return true;
}

function isRetrievalMemoryExpired(memory: RetrievalMemory, currentTime: Date): boolean {
  if (!memory.expiresAt) {
    return false;
  }

  const expiresAt = new Date(memory.expiresAt);
  return !Number.isNaN(expiresAt.valueOf()) && expiresAt <= currentTime;
}
