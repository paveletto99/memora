import { Context, Effect, Layer } from "effect";
import type { Scope } from "effect";
import { PersistenceError } from "./errors.js";
import { openSQLiteConnection } from "./sqlite.js";
import type { OpenSQLiteConnectionOptions, SQLiteConnection } from "./sqlite.js";

/** The SQLite connection that the repositories run against. */
export class DatabaseConnection extends Context.Service<DatabaseConnection, SQLiteConnection>()(
  "@memora/db/DatabaseConnection",
) {
  /** Opens the database with `openSQLiteConnection` and closes it when the layer is released. */
  static layer(options: OpenSQLiteConnectionOptions): Layer.Layer<DatabaseConnection, PersistenceError> {
    return Layer.effect(
      DatabaseConnection,
      acquireSQLiteConnection(options, (cause) => new PersistenceError({ cause, operation: "openSQLiteConnection" })),
    );
  }

  /** Provides a connection that the caller opened and closes itself. */
  static layerFromConnection(connection: SQLiteConnection): Layer.Layer<DatabaseConnection> {
    return Layer.succeed(DatabaseConnection, connection);
  }
}

/** Opens a connection that closes when the surrounding scope closes. */
export function acquireSQLiteConnection<E>(
  options: OpenSQLiteConnectionOptions,
  mapOpenError: (cause: unknown) => E,
): Effect.Effect<SQLiteConnection, E, Scope.Scope> {
  return Effect.acquireRelease(
    Effect.tryPromise({ try: () => openSQLiteConnection(options), catch: mapOpenError }),
    (connection) =>
      Effect.try(() => connection.close()).pipe(
        Effect.catch((error) => Effect.logWarning("Closing the SQLite connection failed", error)),
      ),
  );
}
