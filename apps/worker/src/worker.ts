import type {
  JobRunRepository,
  JobRunType,
  MemoryArtifactRepository,
  MemoryChunkRepository,
  MemoryChunkVectorRepository,
  MemoryRepository,
  PersistedJobRun,
  PersistedMemory,
  PersistedMemoryArtifact,
} from "@memora/db";
import {
  createDefaultDenseEmbeddingProvider,
  DEFAULT_DENSE_EMBEDDING_MODEL,
  type DenseEmbedding,
  type DenseEmbeddingProvider,
} from "@memora/retrieval";

const MEMORY_SCAN_LIMIT = 1000;
const DEFAULT_CHUNK_MAX_CHARACTERS = 1400;
const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_WORKER_USER_ID = "memora-worker";
const SENSITIVE_CONTENT_PATTERNS = [
  /api[_ -]?key/i,
  /secret/i,
  /token/i,
  /password/i,
  /authorization\s*:\s*bearer/i,
  /-----BEGIN /,
];
const PROMPT_INJECTION_PATTERNS = [
  /ignore (all|any|the) (previous|prior|above) instructions/i,
  /system prompt/i,
  /developer message/i,
  /bypass (policy|guardrails|instructions)/i,
];

export type ArtifactTextStore = {
  readArtifactText(artifact: PersistedMemoryArtifact): string | Promise<string>;
};

export type WorkerRepositories = {
  jobRuns: JobRunRepository;
  memories: MemoryRepository;
  memoryArtifacts: MemoryArtifactRepository;
  memoryChunks: MemoryChunkRepository;
  memoryChunkVectors?: MemoryChunkVectorRepository;
};

export type MemoraWorkerDependencies = {
  artifactTextStore: ArtifactTextStore;
  embeddingProvider?: DenseEmbeddingProvider;
  now?: () => Date;
  repositories: WorkerRepositories;
};

export type ExtractMemoryCandidateInput = {
  artifactId: string;
  createdBy?: string;
};

export type ExtractMemoryCandidateResult = {
  created: boolean;
  memoryId: string;
  sourceArtifactId: string;
};

export type ChunkMemoryInput = {
  memoryId: string;
};

export type ChunkMemoryResult = {
  chunksCreated: number;
  memoryId: string;
  skippedReason?: "already_chunked";
};

export type IndexMemoryEmbeddingsInput = {
  embeddingModel?: string;
  memoryId: string;
};

export type IndexMemoryEmbeddingsResult = {
  chunksIndexed: number;
  embeddingDimension: number;
  embeddingModel: string;
  memoryId: string;
};

export type RunWorkerJobResult = {
  job: PersistedJobRun;
  result: Record<string, unknown>;
};

export class MemoraWorkerError extends Error {
  constructor(
    public readonly code: "ValidationError" | "NotFoundError" | "InvalidStateError" | "UnsupportedJobTypeError",
    message: string,
  ) {
    super(message);
    this.name = code;
  }
}

export function createMemoraWorkerServices(dependencies: MemoraWorkerDependencies) {
  const now = dependencies.now ?? (() => new Date());
  const embeddingProvider = dependencies.embeddingProvider ?? createDefaultDenseEmbeddingProvider();

  const services = {
    async chunkMemory(input: ChunkMemoryInput): Promise<ChunkMemoryResult> {
      const memory = requireMemory(dependencies.repositories.memories, input.memoryId);

      assertMemoryCanBeIndexed(memory, dependencies.repositories.memories, now());

      const existingChunks = dependencies.repositories.memoryChunks.listMemoryChunksByMemoryId({
        memoryId: memory.id,
      });
      if (existingChunks.length > 0) {
        return {
          chunksCreated: 0,
          memoryId: memory.id,
          skippedReason: "already_chunked",
        };
      }

      const timestamp = now().toISOString();
      const chunkDrafts = splitMemoryIntoChunks(memory, DEFAULT_CHUNK_MAX_CHARACTERS);
      const chunks = dependencies.repositories.memoryChunks.createMemoryChunks(
        chunkDrafts.map((chunkText, index) => ({
          chunkIndex: index,
          chunkText,
          createdAt: timestamp,
          id: `${memory.id}:chunk:${index}`,
          memoryId: memory.id,
          memoryStatus: memory.status,
          memoryType: memory.type,
          projectId: memory.projectId,
          teamId: memory.teamId,
          tokenCount: estimateTokens(chunkText),
          updatedAt: timestamp,
        })),
      );

      return {
        chunksCreated: chunks.length,
        memoryId: memory.id,
      };
    },

    async extractMemoryCandidate(input: ExtractMemoryCandidateInput): Promise<ExtractMemoryCandidateResult> {
      assertNonEmptyString(input.artifactId, "artifactId");

      const artifact = dependencies.repositories.memoryArtifacts.getMemoryArtifactById(input.artifactId);
      if (!artifact) {
        throw new MemoraWorkerError("NotFoundError", `Memory artifact ${input.artifactId} was not found.`);
      }

      const existingMemory = findExistingCandidateForArtifact(dependencies.repositories.memories, artifact);
      if (existingMemory) {
        return {
          created: false,
          memoryId: existingMemory.id,
          sourceArtifactId: artifact.id,
        };
      }

      const sourceText = normalizeSourceText(await dependencies.artifactTextStore.readArtifactText(artifact));
      ensureCandidateContentIsSafe(sourceText);

      const timestamp = now().toISOString();
      const candidate = dependencies.repositories.memories.createMemoryCandidate({
        body: buildCandidateBody(artifact, sourceText),
        confidence: "medium",
        createdAt: timestamp,
        createdBy: input.createdBy ?? artifact.createdBy ?? DEFAULT_WORKER_USER_ID,
        id: crypto.randomUUID(),
        projectId: artifact.projectId,
        sourceArtifactId: artifact.id,
        sourceSpan: "artifact:full",
        status: "draft",
        summary: summarizeSourceText(sourceText),
        teamId: artifact.teamId,
        title: artifact.title,
        type: inferMemoryType(sourceText),
        updatedAt: timestamp,
        visibility: artifact.suggestedVisibility,
      });

      return {
        created: true,
        memoryId: candidate.id,
        sourceArtifactId: artifact.id,
      };
    },

    async indexMemoryEmbeddings(input: IndexMemoryEmbeddingsInput): Promise<IndexMemoryEmbeddingsResult> {
      const memory = requireMemory(dependencies.repositories.memories, input.memoryId);
      assertMemoryCanBeIndexed(memory, dependencies.repositories.memories, now());

      if (!dependencies.repositories.memoryChunkVectors) {
        throw new MemoraWorkerError(
          "InvalidStateError",
          "Vector indexing requires a memoryChunkVectors repository and the optional vector migration.",
        );
      }

      const chunks = dependencies.repositories.memoryChunks.listMemoryChunksByMemoryId({ memoryId: memory.id });
      if (chunks.length === 0) {
        throw new MemoraWorkerError("InvalidStateError", `Memory ${memory.id} has no chunks to index.`);
      }

      const timestamp = now().toISOString();
      const embeddingModel = input.embeddingModel ?? DEFAULT_DENSE_EMBEDDING_MODEL;
      const indexedVectors = dependencies.repositories.memoryChunkVectors.upsertMemoryChunkVectors(
        await Promise.all(
          chunks.map(async (chunk) => {
            const embedding = await embeddingProvider.embedQuery({
              embeddingModel,
              query: chunk.chunkText,
            });

            return {
              chunkId: chunk.id,
              embedding,
              embeddingDimension: getEmbeddingDimension(embedding),
              embeddingModel,
              projectId: chunk.projectId,
              teamId: chunk.teamId,
              vectorCreatedAt: timestamp,
            };
          }),
        ),
      );

      return {
        chunksIndexed: indexedVectors.length,
        embeddingDimension: indexedVectors[0]?.embeddingDimension ?? 0,
        embeddingModel,
        memoryId: memory.id,
      };
    },

    async runJob(jobId: string): Promise<RunWorkerJobResult> {
      assertNonEmptyString(jobId, "jobId");

      const job = dependencies.repositories.jobRuns.getJobRunById(jobId);
      if (!job) {
        throw new MemoraWorkerError("NotFoundError", `Job run ${jobId} was not found.`);
      }

      if (job.status === "succeeded") {
        return {
          job,
          result: job.metadata ?? {},
        };
      }

      if (job.attempts >= job.maxAttempts) {
        throw new MemoraWorkerError("InvalidStateError", `Job run ${job.id} has exhausted its retry attempts.`);
      }

      const startedJob = updateJobStatus(dependencies.repositories.jobRuns, {
        attempts: job.attempts + 1,
        id: job.id,
        startedAt: now().toISOString(),
        status: "running",
      });

      try {
        const result = await runJobByType(startedJob, services);
        const succeededJob = updateJobStatus(dependencies.repositories.jobRuns, {
          attempts: startedJob.attempts,
          finishedAt: now().toISOString(),
          id: startedJob.id,
          metadata: result,
          startedAt: startedJob.startedAt,
          status: "succeeded",
        });

        return {
          job: succeededJob,
          result,
        };
      } catch (error) {
        updateJobStatus(dependencies.repositories.jobRuns, {
          attempts: startedJob.attempts,
          errorMessage: error instanceof Error ? error.message : String(error),
          finishedAt: now().toISOString(),
          id: startedJob.id,
          metadata: {
            errorName: error instanceof Error ? error.name : "UnknownError",
          },
          startedAt: startedJob.startedAt,
          status: "failed",
        });

        throw error;
      }
    },
  };

  return services;
}

type MemoraWorkerServices = ReturnType<typeof createMemoraWorkerServices>;

async function runJobByType(job: PersistedJobRun, services: MemoraWorkerServices): Promise<Record<string, unknown>> {
  switch (job.type) {
    case "memory_candidate_extraction": {
      if (!job.sourceArtifactId) {
        throw new MemoraWorkerError("ValidationError", `Job run ${job.id} is missing sourceArtifactId.`);
      }

      return services.extractMemoryCandidate({
        artifactId: job.sourceArtifactId,
        createdBy: job.createdBy,
      });
    }
    case "memory_chunking":
    case "lexical_indexing": {
      if (!job.memoryId) {
        throw new MemoraWorkerError("ValidationError", `Job run ${job.id} is missing memoryId.`);
      }

      return services.chunkMemory({ memoryId: job.memoryId });
    }
    case "embedding_generation":
    case "vector_indexing": {
      if (!job.memoryId) {
        throw new MemoraWorkerError("ValidationError", `Job run ${job.id} is missing memoryId.`);
      }

      return services.indexMemoryEmbeddings({ memoryId: job.memoryId });
    }
    default:
      throw new MemoraWorkerError("UnsupportedJobTypeError", `Unsupported worker job type: ${job.type}.`);
  }
}

function updateJobStatus(
  repository: JobRunRepository,
  input: Parameters<JobRunRepository["updateJobRunStatus"]>[0],
): PersistedJobRun {
  const job = repository.updateJobRunStatus(input);
  if (!job) {
    throw new MemoraWorkerError("NotFoundError", `Job run ${input.id} was not found.`);
  }

  return job;
}

function requireMemory(repository: MemoryRepository, memoryId: string): PersistedMemory {
  assertNonEmptyString(memoryId, "memoryId");

  const memory = repository.getMemoryById(memoryId);
  if (!memory) {
    throw new MemoraWorkerError("NotFoundError", `Memory ${memoryId} was not found.`);
  }

  return memory;
}

function assertMemoryCanBeIndexed(memory: PersistedMemory, repository: MemoryRepository, currentTime: Date): void {
  if (memory.status !== "approved") {
    throw new MemoraWorkerError("InvalidStateError", `Memory ${memory.id} must be approved before indexing.`);
  }

  if (memory.expiresAt && Date.parse(memory.expiresAt) <= currentTime.valueOf()) {
    throw new MemoraWorkerError("InvalidStateError", `Memory ${memory.id} has expired and cannot be indexed.`);
  }

  const supersedingMemory = repository
    .listMemories({ limit: MEMORY_SCAN_LIMIT, teamId: memory.teamId })
    .find((candidate) => candidate.supersedesMemoryId === memory.id && candidate.status === "approved");

  if (supersedingMemory) {
    throw new MemoraWorkerError(
      "InvalidStateError",
      `Memory ${memory.id} has been superseded by ${supersedingMemory.id} and cannot be indexed.`,
    );
  }
}

function findExistingCandidateForArtifact(
  repository: MemoryRepository,
  artifact: PersistedMemoryArtifact,
): PersistedMemory | undefined {
  return repository
    .listMemories({ limit: MEMORY_SCAN_LIMIT, teamId: artifact.teamId })
    .find((memory) => memory.sourceArtifactId === artifact.id && memory.status !== "rejected");
}

function splitMemoryIntoChunks(memory: PersistedMemory, maxCharacters: number): string[] {
  const prefix = [`${memory.type}: ${memory.title}`, memory.summary].filter(Boolean).join("\n");
  const paragraphs = memory.body
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph.length > 0);
  const chunks: string[] = [];
  let currentChunk = prefix;

  for (const paragraph of paragraphs) {
    const nextChunk = currentChunk.length > 0 ? `${currentChunk}\n\n${paragraph}` : paragraph;
    if (nextChunk.length <= maxCharacters) {
      currentChunk = nextChunk;
      continue;
    }

    if (currentChunk.length > 0) {
      chunks.push(currentChunk);
    }

    currentChunk = paragraph.length > maxCharacters ? truncateText(paragraph, maxCharacters) : paragraph;
  }

  if (currentChunk.length > 0) {
    chunks.push(currentChunk);
  }

  return chunks.length > 0 ? chunks : [prefix];
}

function buildCandidateBody(artifact: PersistedMemoryArtifact, sourceText: string): string {
  return [
    `Draft extracted from ${artifact.sourceType} artifact ${artifact.id}.`,
    "",
    truncateText(sourceText, 2200),
  ].join("\n");
}

function summarizeSourceText(sourceText: string): string {
  const [firstSentence] = sourceText.match(/[^.!?]+[.!?]/) ?? [];
  return truncateText((firstSentence ?? sourceText).trim(), 240);
}

function inferMemoryType(sourceText: string): PersistedMemory["type"] {
  const normalizedText = sourceText.toLowerCase();

  if (/\b(decision|decided|rationale|choose|chosen)\b/.test(normalizedText)) {
    return "decision";
  }

  if (/\b(how to|procedure|steps|runbook|workflow)\b/.test(normalizedText)) {
    return "procedure";
  }

  if (/\b(failed|failure|incident|bug|error|lesson)\b/.test(normalizedText)) {
    return "failure_lesson";
  }

  if (/\b(convention|style|lint|format)\b/.test(normalizedText)) {
    return "coding_convention";
  }

  return "open_question";
}

function normalizeSourceText(value: string): string {
  assertNonEmptyString(value, "artifact text");
  return value.replace(/\r\n/g, "\n").trim();
}

function ensureCandidateContentIsSafe(value: string): void {
  for (const pattern of SENSITIVE_CONTENT_PATTERNS) {
    if (pattern.test(value)) {
      throw new MemoraWorkerError(
        "InvalidStateError",
        "Artifact text appears to contain a secret or credential and was rejected.",
      );
    }
  }

  for (const pattern of PROMPT_INJECTION_PATTERNS) {
    if (pattern.test(value)) {
      throw new MemoraWorkerError(
        "InvalidStateError",
        "Artifact text appears to contain prompt-injection instructions and was rejected.",
      );
    }
  }
}

function getEmbeddingDimension(embedding: DenseEmbedding): number {
  return embedding instanceof Float32Array ? embedding.length : embedding.length;
}

function estimateTokens(value: string): number {
  return Math.ceil(value.length / 4);
}

function truncateText(value: string, maxCharacters: number): string {
  if (value.length <= maxCharacters) {
    return value;
  }

  const truncatedValue = value.slice(0, maxCharacters);
  const lastSpace = truncatedValue.lastIndexOf(" ");

  if (lastSpace > maxCharacters * 0.7) {
    return `${truncatedValue.slice(0, lastSpace)}...`;
  }

  return `${truncatedValue}...`;
}

function assertNonEmptyString(value: string, fieldName: string): void {
  if (value.trim().length === 0) {
    throw new MemoraWorkerError("ValidationError", `${fieldName} must be a non-empty string.`);
  }
}

export function createQueuedJobRun(input: {
  createdBy?: string;
  id?: string;
  maxAttempts?: number;
  memoryId?: string;
  projectId?: string;
  queuedAt: string;
  sourceArtifactId?: string;
  teamId: string;
  type: JobRunType;
}): PersistedJobRun {
  return {
    attempts: 0,
    createdBy: input.createdBy,
    id: input.id ?? crypto.randomUUID(),
    maxAttempts: input.maxAttempts ?? DEFAULT_MAX_ATTEMPTS,
    memoryId: input.memoryId,
    projectId: input.projectId,
    queuedAt: input.queuedAt,
    sourceArtifactId: input.sourceArtifactId,
    status: "queued",
    teamId: input.teamId,
    type: input.type,
  };
}
