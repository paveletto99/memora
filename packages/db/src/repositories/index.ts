import type { SQLiteConnection } from "../sqlite.js";
import { type AuditEventRepository, createAuditEventRepository } from "./auditEventRepository.js";
import { createJobRunRepository, type JobRunRepository } from "./jobRunRepository.js";
import { createMemoryArtifactRepository, type MemoryArtifactRepository } from "./memoryArtifactRepository.js";
import { createMemoryChunkRepository, type MemoryChunkRepository } from "./memoryChunkRepository.js";
import {
  createMemoryChunkVectorRepository,
  MEMORY_CHUNK_VECTOR_DIMENSION,
  type MemoryChunkVectorRepository,
} from "./memoryChunkVectorRepository.js";
import { createMemoryConflictRepository, type MemoryConflictRepository } from "./memoryConflictRepository.js";
import { createMemoryRepository, type MemoryRepository } from "./memoryRepository.js";
import { createRetrievalTraceRepository, type RetrievalTraceRepository } from "./retrievalTraceRepository.js";
import { createSkillRepository, type SkillRepository } from "./skillRepository.js";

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
