export type {
  ApplyMigrationsOptions,
  ApplyMigrationsResult,
  LoadedMigration,
  ValidateMigrationsOptions,
  ValidationResult,
} from "./migrations.js";
export {
  applyMigrations,
  DEFAULT_DATABASE_PATH,
  loadMigrations,
  MIGRATIONS_TABLE_NAME,
  resolveDatabasePath,
  validateMigrations,
} from "./migrations.js";
export type {
  DatabaseRepositories,
  MemoryArtifactRepository,
  MemoryChunkRepository,
  MemoryChunkVectorRepository,
  MemoryRepository,
} from "./repositories/index.js";
export {
  createDatabaseRepositories,
  createMemoryArtifactRepository,
  createMemoryChunkRepository,
  createMemoryChunkVectorRepository,
  createMemoryRepository,
} from "./repositories/index.js";

export type {
  OpenSQLiteConnectionOptions,
  SQLiteConnection,
  SQLiteParameter,
  SQLiteStatement,
} from "./sqlite.js";
export { openSQLiteConnection } from "./sqlite.js";

export type {
  CreateMemoryArtifactInput,
  CreateMemoryCandidateInput,
  CreateMemoryChunkInput,
  CreateMemoryChunkVectorInput,
  CreateMemoryInput,
  LexicalMemoryChunkResult,
  ListMemoriesOptions,
  ListMemoryArtifactsOptions,
  ListMemoryChunksOptions,
  MemoryArtifactSourceType,
  MemoryChunkVectorEmbedding,
  MemoryConfidence,
  MemoryStatus,
  MemoryType,
  MemoryVisibility,
  PersistedMemory,
  PersistedMemoryArtifact,
  PersistedMemoryChunk,
  PersistedMemoryChunkVector,
  SearchMemoryChunksLexicalOptions,
  SearchMemoryChunksVectorOptions,
  UpdateMemoryStatusInput,
  VectorMemoryChunkResult,
} from "./types.js";
