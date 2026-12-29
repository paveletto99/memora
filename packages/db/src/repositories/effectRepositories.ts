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

/**
 * Effect versions of the repositories in `Subset`, under the same keys. Repositories that are optional
 * in `Subset` stay optional; keys that are not DatabaseRepositories members are dropped.
 */
export type EffectRepositories<Subset extends Partial<DatabaseRepositories>> = {
  readonly [Name in keyof Subset as Name extends keyof DatabaseRepositories ? Name : never]: EffectRepository<
    Subset[Name]
  >;
};

export type RepositoriesShape = EffectRepositories<DatabaseRepositories>;

// The `<Repository>` part of each operation and span name.
const REPOSITORY_NAMES: { readonly [Name in keyof DatabaseRepositories]: string } = {
  auditEvents: "AuditEventRepository",
  jobRuns: "JobRunRepository",
  memoryArtifacts: "MemoryArtifactRepository",
  memoryChunks: "MemoryChunkRepository",
  memoryChunkVectors: "MemoryChunkVectorRepository",
  memoryConflicts: "MemoryConflictRepository",
  memories: "MemoryRepository",
  retrievalTraces: "RetrievalTraceRepository",
  skills: "SkillRepository",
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

      return Repositories.of(toEffectRepositories(repositories));
    }),
  );
}

/**
 * Wraps repositories the caller already holds, such as a subset created over its own connection or
 * test doubles, the way `Repositories.layer` wraps the ones it creates. Each repository's own function
 * properties become Effect methods; absent and `undefined` repositories are left out.
 */
export function toEffectRepositories<Subset extends Partial<DatabaseRepositories>>(
  repositories: Subset,
): EffectRepositories<Subset> {
  const given: Partial<DatabaseRepositories> = repositories;
  const wrapped = Object.keys(given)
    .filter(isRepositoryKey)
    .flatMap((name) => {
      const repository = given[name];

      return repository === undefined ? [] : [[name, toEffectRepository(REPOSITORY_NAMES[name], repository)] as const];
    });

  // `wrapped` holds an Effect version of each DatabaseRepositories member present in `repositories`,
  // under its own key, which is what EffectRepositories describes. TypeScript cannot relate entries
  // built at runtime to that mapped type.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see the comment above
  return Object.fromEntries(wrapped) as EffectRepositories<Subset>;
}

function isRepositoryKey(key: string): key is keyof DatabaseRepositories {
  return Object.hasOwn(REPOSITORY_NAMES, key);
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

  // `methods` holds every method of `repository` under its own name, called with the same arguments
  // and succeeding with the method's return value, which is what EffectRepository describes.
  // TypeScript cannot relate entries built at runtime to that mapped type.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see the comment above
  return Object.fromEntries(methods) as EffectRepository<Repository>;
}
