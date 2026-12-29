import { Predicate, Schema } from "effect";

/**
 * A database operation failed. `operation` names the step that threw, such as
 * `MemoryRepository.getMemoryById` or `openSQLiteConnection`, and `cause` is what the driver or
 * repository threw. The message includes the cause for logs; transports should map this error to
 * InternalError rather than show it to clients.
 */
export class PersistenceError extends Schema.TaggedError<PersistenceError>()("PersistenceError", {
  cause: Schema.Defect(),
  operation: Schema.String,
}) {
  override get message(): string {
    return `${this.operation} failed: ${describeCause(this.cause)}`;
  }
}

/**
 * Migrating `databasePath` failed. `migrationId` names the migration whose SQL or bookkeeping insert
 * threw; pending migrations run in one transaction, so none of them were applied.
 */
export class MigrationError extends Schema.TaggedError<MigrationError>()("MigrationError", {
  cause: Schema.Defect(),
  databasePath: Schema.String,
  migrationId: Schema.optional(Schema.String),
}) {
  override get message(): string {
    const failedMigration = this.migrationId === undefined ? "" : ` at ${this.migrationId}`;
    return `Migrating ${this.databasePath} failed${failedMigration}: ${describeCause(this.cause)}`;
  }
}

function describeCause(cause: unknown): string {
  return Predicate.isError(cause) ? cause.message : String(cause);
}
