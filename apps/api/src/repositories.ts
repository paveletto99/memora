import { DatabaseConnection, Repositories, toEffectRepositories } from "@memora/db";
import type {
  AuditEventRepository,
  EffectRepositories,
  JobRunRepository,
  MemoryArtifactRepository,
  MemoryChunkRepository,
  MemoryChunkVectorRepository,
  MemoryConflictRepository,
  MemoryRepository,
  PersistenceError,
  RetrievalTraceRepository,
  SkillRepository,
} from "@memora/db";
import { Context, Effect, Layer, Predicate, Schema } from "effect";

/** The synchronous repositories a caller can inject instead of a database path. */
export type ApiRepositories = {
  auditEvents: AuditEventRepository;
  jobRuns: JobRunRepository;
  memoryArtifacts: MemoryArtifactRepository;
  memoryChunks: MemoryChunkRepository;
  memoryChunkVectors?: MemoryChunkVectorRepository;
  memoryConflicts: MemoryConflictRepository;
  memories: MemoryRepository;
  retrievalTraces: RetrievalTraceRepository;
  skills: SkillRepository;
};

export type GraphqlRepositoriesShape = EffectRepositories<ApiRepositories>;

/** The SQLite database the API was pointed at has no Memora tables yet. */
export class UnmigratedDatabaseError extends Schema.TaggedError<UnmigratedDatabaseError>()("UnmigratedDatabaseError", {
  cause: Schema.Defect(),
  databasePath: Schema.String,
}) {
  override get message(): string {
    const originalMessage = Predicate.isError(this.cause) ? this.cause.message : String(this.cause);

    return `Unable to start Memora GraphQL API because the SQLite database at ${this.databasePath} is not migrated. Run "pnpm db:migrate" from the repository root, or point MEMORA_API_DATABASE_PATH/MEMORA_DATABASE_PATH to an existing migrated database. Original error: ${originalMessage}`;
  }
}

/**
 * The repositories the GraphQL services read and write. Injected repositories may leave out
 * `memoryChunkVectors`; dense search then finds nothing.
 */
export class GraphqlRepositories extends Context.Service<GraphqlRepositories, GraphqlRepositoriesShape>()(
  "@memora/api/GraphqlRepositories",
) {
  /**
   * Opens the SQLite database at `databasePath` (the db layer's default when undefined) and closes it
   * when the layer is released.
   */
  static layerFromDatabase(
    databasePath: string | undefined,
  ): Layer.Layer<GraphqlRepositories, UnmigratedDatabaseError | PersistenceError> {
    return Layer.effect(GraphqlRepositories, Repositories).pipe(
      Layer.provide(Repositories.layer),
      Layer.catchTag("PersistenceError", reportUnmigratedDatabase),
      Layer.provide(DatabaseConnection.layer({ databasePath })),
    );
  }

  /** Serves repositories the caller created and closes itself. */
  static layerFromRepositories(repositories: ApiRepositories): Layer.Layer<GraphqlRepositories> {
    return Layer.succeed(GraphqlRepositories, toEffectRepositories(repositories));
  }
}

// Creating the repositories prepares statements against every table, so a database that was never
// migrated fails with "no such table". Other failures keep their PersistenceError.
function reportUnmigratedDatabase(
  error: PersistenceError,
): Layer.Layer<GraphqlRepositories, UnmigratedDatabaseError | PersistenceError, DatabaseConnection> {
  return Layer.effect(
    GraphqlRepositories,
    Effect.gen(function* () {
      const connection = yield* DatabaseConnection;

      return yield* Effect.fail(
        Predicate.isError(error.cause) && /no such table:/i.test(error.cause.message)
          ? new UnmigratedDatabaseError({ cause: error.cause, databasePath: connection.databasePath })
          : error,
      );
    }),
  );
}
