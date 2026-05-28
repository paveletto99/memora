import type { SQLiteConnection } from "../sqlite.js";
import { createMemoryArtifactRepository, type MemoryArtifactRepository } from "./memoryArtifactRepository.js";
import { createMemoryChunkRepository, type MemoryChunkRepository } from "./memoryChunkRepository.js";
import { createMemoryChunkVectorRepository, type MemoryChunkVectorRepository } from "./memoryChunkVectorRepository.js";
import { createMemoryRepository, type MemoryRepository } from "./memoryRepository.js";

export type { MemoryArtifactRepository, MemoryChunkRepository, MemoryChunkVectorRepository, MemoryRepository };

export {
  createMemoryArtifactRepository,
  createMemoryChunkRepository,
  createMemoryChunkVectorRepository,
  createMemoryRepository,
};

export type DatabaseRepositories = {
  memoryArtifacts: MemoryArtifactRepository;
  memoryChunks: MemoryChunkRepository;
  memoryChunkVectors: MemoryChunkVectorRepository;
  memories: MemoryRepository;
};

export function createDatabaseRepositories(connection: SQLiteConnection): DatabaseRepositories {
  return {
    memoryArtifacts: createMemoryArtifactRepository(connection),
    memoryChunks: createMemoryChunkRepository(connection),
    memoryChunkVectors: createMemoryChunkVectorRepository(connection),
    memories: createMemoryRepository(connection),
  };
}
