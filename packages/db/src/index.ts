export {
    applyMigrations, DEFAULT_DATABASE_PATH, loadMigrations, MIGRATIONS_TABLE_NAME, resolveDatabasePath,
    validateMigrations
} from "./migrations.js";

export {
    openSQLiteConnection
} from "./sqlite.js";

export {
    createDatabaseRepositories,
    createMemoryChunkRepository,
    createMemoryChunkVectorRepository,
    createMemoryRepository
} from "./repositories/index.js";

export type {
    ApplyMigrationsOptions,
    ApplyMigrationsResult,
    LoadedMigration,
    ValidateMigrationsOptions,
    ValidationResult
} from "./migrations.js";

export type {
    OpenSQLiteConnectionOptions,
    SQLiteConnection,
    SQLiteParameter,
    SQLiteStatement
} from "./sqlite.js";

export type {
    DatabaseRepositories,
    MemoryChunkRepository,
    MemoryChunkVectorRepository,
    MemoryRepository
} from "./repositories/index.js";

export type {
    CreateMemoryCandidateInput,
    CreateMemoryChunkInput,
    CreateMemoryChunkVectorInput,
    CreateMemoryInput,
    LexicalMemoryChunkResult,
    ListMemoriesOptions,
    ListMemoryChunksOptions,
    MemoryChunkVectorEmbedding,
    MemoryConfidence,
    MemoryStatus,
    MemoryType,
    MemoryVisibility,
    PersistedMemory,
    PersistedMemoryChunk,
    PersistedMemoryChunkVector,
    SearchMemoryChunksLexicalOptions,
    SearchMemoryChunksVectorOptions,
    UpdateMemoryStatusInput,
    VectorMemoryChunkResult
} from "./types.js";

