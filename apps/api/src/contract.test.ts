import { createDatabaseRepositories, loadMigrations, openSQLiteConnection } from "@memora/db";
import { buildClientSchema, getIntrospectionQuery, printSchema } from "graphql";
import type { IntrospectionQuery } from "graphql";
import { describe, expect, it } from "vitest";
import { createMemoraGraphqlServer } from "./server.js";

// The web UI and admin tools depend on the schema the server actually serves. Introspect
// it through the server's own execution path so any schema change shows up in review as
// a diff of the snapshot file.
describe("GraphQL contract", () => {
  it("serves the reviewed schema", async () => {
    const connection = await openSQLiteConnection({ databasePath: ":memory:" });
    for (const migration of await loadMigrations()) {
      connection.exec(migration.sql);
    }

    const server = await createMemoraGraphqlServer({ repositories: createDatabaseRepositories(connection) });

    try {
      const result = await server.executeOperation({
        caller: { projectIds: [], userId: "contract-test" },
        query: getIntrospectionQuery(),
      });

      expect(result.errors).toBeUndefined();
      if (!isIntrospectionQuery(result.data)) {
        throw new Error("Introspection returned no __schema.");
      }

      await expect(`${printSchema(buildClientSchema(result.data))}\n`).toMatchFileSnapshot(
        "__snapshots__/schema.graphql",
      );
    } finally {
      await server.close();
      connection.close();
    }
  });
});

function isIntrospectionQuery(data: unknown): data is IntrospectionQuery {
  return typeof data === "object" && data !== null && "__schema" in data;
}
