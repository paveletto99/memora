import type { SQLiteConnection } from "../sqlite.js";
import {
    createMemoryChunkRepository,
    type MemoryChunkRepository,
} from "./memoryChunkRepository.js";
import {
    createMemoryChunkVectorRepository,
    type MemoryChunkVectorRepository,
} from "./memoryChunkVectorRepository.js";
import {
    createMemoryRepository,
    type MemoryRepository,
} from "./memoryRepository.js";

export {
    createMemoryChunkRepository,
    createMemoryChunkVectorRepository,
    createMemoryRepository
};

    export type {
        MemoryChunkRepository,
        MemoryChunkVectorRepository,
        MemoryRepository
    };

export type DatabaseRepositories = {
  memoryChunks: MemoryChunkRepository;
  memoryChunkVectors: MemoryChunkVectorRepository;
  memories: MemoryRepository;
};

export function createDatabaseRepositories(connection: SQLiteConnection): DatabaseRepositories {
  return {
    memoryChunks: createMemoryChunkRepository(connection),
    memoryChunkVectors: createMemoryChunkVectorRepository(connection),
    memories: createMemoryRepository(connection),
  };
}
