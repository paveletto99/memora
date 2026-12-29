import { Context, Effect, Layer, Predicate } from "effect";
import { DatabaseConnection } from "../databaseConnection.js";
import { PersistenceError } from "../errors.js";
import { createDatabaseRepositories } from "./index.js";
import type { DatabaseRepositories } from "./index.js";

/**
 * A repository whose methods return Effects. Each call runs the synchronous method, including any
 * transaction it opens, inside one `Effect.try` and a span named `<Repository>.<method>`, and
 * fails with a PersistenceError carrying that name instead of throwing.
 */
export type EffectRepository<Repository> = {
  readonly [Method in keyof Repository]: Repository[Method] extends (...args: infer Args) => infer Result
    ? (...args: Args) => Effect.Effect<Result, PersistenceError>
    : never;
};

export type RepositoriesShape = {
  readonly [Name in keyof DatabaseRepositories]: EffectRepository<DatabaseRepositories[Name]>;
};

/** All repositories over the DatabaseConnection, with Effect-returning methods. */
export class Repositories extends Context.Service<Repositories, RepositoriesShape>()("@memora/db/Repositories") {
  /** Fails with PersistenceError("createDatabaseRepositories") when the database is not migrated. */
  static readonly layer: Layer.Layer<Repositories, PersistenceError, DatabaseConnection> = Layer.effect(
    Repositories,
    Effect.gen(function* () {
      const connection = yield* DatabaseConnection;
      const repositories = yield* Effect.try({
        try: () => createDatabaseRepositories(connection),
        catch: (cause) => new PersistenceError({ cause, operation: "createDatabaseRepositories" }),
      });

      return Repositories.of({
        auditEvents: toEffectRepository("AuditEventRepository", repositories.auditEvents),
        jobRuns: toEffectRepository("JobRunRepository", repositories.jobRuns),
        memoryArtifacts: toEffectRepository("MemoryArtifactRepository", repositories.memoryArtifacts),
        memoryChunks: toEffectRepository("MemoryChunkRepository", repositories.memoryChunks),
        memoryChunkVectors: toEffectRepository("MemoryChunkVectorRepository", repositories.memoryChunkVectors),
        memoryConflicts: toEffectRepository("MemoryConflictRepository", repositories.memoryConflicts),
        memories: toEffectRepository("MemoryRepository", repositories.memories),
        retrievalTraces: toEffectRepository("RetrievalTraceRepository", repositories.retrievalTraces),
        skills: toEffectRepository("SkillRepository", repositories.skills),
      });
    }),
  );
}

function toEffectRepository<Repository extends Record<string, unknown>>(
  repositoryName: string,
  repository: Repository,
): EffectRepository<Repository> {
  const methods = Object.entries(repository).flatMap(([methodName, method]) => {
    if (!Predicate.isFunction(method)) {
      return [];
    }

    const operation = `${repositoryName}.${methodName}`;
    const effectMethod = Effect.fn(operation)(function* (...args: Array<unknown>) {
      return yield* Effect.try({
        try: () => {
          // Called on the repository because some methods use `this` (createMemoryCandidate).
          const result: unknown = method.apply(repository, args);
          return result;
        },
        catch: (cause) => new PersistenceError({ cause, operation }),
      });
    });

    return [[methodName, effectMethod] as const];
  });

  // The only cast: `methods` holds every method of `repository` under its own name, called with the
  // same arguments and succeeding with the method's return value, which is what EffectRepository
  // describes. TypeScript cannot relate entries built at runtime to that mapped type.
  return Object.fromEntries(methods) as EffectRepository<Repository>;
}
