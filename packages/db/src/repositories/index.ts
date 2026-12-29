import type { SQLiteConnection } from "../sqlite.js";
import { createAuditEventRepository } from "./auditEventRepository.js";
import type { AuditEventRepository } from "./auditEventRepository.js";
import { createJobRunRepository } from "./jobRunRepository.js";
import type { JobRunRepository } from "./jobRunRepository.js";
import { createMemoryArtifactRepository } from "./memoryArtifactRepository.js";
import type { MemoryArtifactRepository } from "./memoryArtifactRepository.js";
import { createMemoryChunkRepository } from "./memoryChunkRepository.js";
import type { MemoryChunkRepository } from "./memoryChunkRepository.js";
import { createMemoryChunkVectorRepository, MEMORY_CHUNK_VECTOR_DIMENSION } from "./memoryChunkVectorRepository.js";
import type { MemoryChunkVectorRepository } from "./memoryChunkVectorRepository.js";
import { createMemoryConflictRepository } from "./memoryConflictRepository.js";
import type { MemoryConflictRepository } from "./memoryConflictRepository.js";
import { createMemoryRepository } from "./memoryRepository.js";
import type { MemoryRepository } from "./memoryRepository.js";
import { createRetrievalTraceRepository } from "./retrievalTraceRepository.js";
import type { RetrievalTraceRepository } from "./retrievalTraceRepository.js";
import { createSkillRepository } from "./skillRepository.js";
import type { SkillRepository } from "./skillRepository.js";

export type {
  AuditEventRepository,
  JobRunRepository,
  MemoryArtifactRepository,
  MemoryChunkRepository,
  MemoryChunkVectorRepository,
  MemoryConflictRepository,
  MemoryRepository,
  RetrievalTraceRepository,
  SkillRepository,
};

export {
  createAuditEventRepository,
  createJobRunRepository,
  createMemoryArtifactRepository,
  createMemoryChunkRepository,
  createMemoryChunkVectorRepository,
  createMemoryConflictRepository,
  createMemoryRepository,
  createRetrievalTraceRepository,
  createSkillRepository,
  MEMORY_CHUNK_VECTOR_DIMENSION,
};

export type DatabaseRepositories = {
  auditEvents: AuditEventRepository;
  jobRuns: JobRunRepository;
  memoryArtifacts: MemoryArtifactRepository;
  memoryChunks: MemoryChunkRepository;
  memoryChunkVectors: MemoryChunkVectorRepository;
  memoryConflicts: MemoryConflictRepository;
  memories: MemoryRepository;
  retrievalTraces: RetrievalTraceRepository;
  skills: SkillRepository;
};

export function createDatabaseRepositories(connection: SQLiteConnection): DatabaseRepositories {
  return {
    auditEvents: createAuditEventRepository(connection),
    jobRuns: createJobRunRepository(connection),
    memoryArtifacts: createMemoryArtifactRepository(connection),
    memoryChunks: createMemoryChunkRepository(connection),
    memoryChunkVectors: createMemoryChunkVectorRepository(connection),
    memoryConflicts: createMemoryConflictRepository(connection),
    memories: createMemoryRepository(connection),
    retrievalTraces: createRetrievalTraceRepository(connection),
    skills: createSkillRepository(connection),
  };
}
