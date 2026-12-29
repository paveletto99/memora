import { createDatabaseRepositories, loadMigrations, openSQLiteConnection } from "@memora/db";
import { isJSONRPCErrorResponse, isJSONRPCResultResponse, LATEST_PROTOCOL_VERSION } from "@modelcontextprotocol/server";
import type { JSONRPCMessage, JSONRPCRequest, JSONRPCResultResponse, Transport } from "@modelcontextprotocol/server";
import { describe, expect, it } from "vitest";
import { createMcpServer } from "./server.js";

// Agents see the JSON returned by tools/list, prompts/list and resources/templates/list,
// not the zod schemas behind it. Any change to that JSON is a contract change and must
// show up in review as a diff of the snapshot file.
describe("MCP contract", () => {
  it("lists the registered tools, prompts and resource templates", async () => {
    const connection = await openSQLiteConnection({ databasePath: ":memory:" });
    for (const migration of await loadMigrations()) {
      connection.exec(migration.sql);
    }

    const created = await createMcpServer({ repositories: createDatabaseRepositories(connection) });
    const client = createInMemoryClient();

    try {
      await created.server.connect(client.serverTransport);
      await client.request("initialize", {
        capabilities: {},
        clientInfo: { name: "memora-contract-test", version: "0.0.0" },
        protocolVersion: LATEST_PROTOCOL_VERSION,
      });
      client.notify("notifications/initialized");

      const contract = {
        prompts: await client.request("prompts/list"),
        resourceTemplates: await client.request("resources/templates/list"),
        tools: await client.request("tools/list"),
      };

      await expect(`${JSON.stringify(contract, null, 2)}\n`).toMatchFileSnapshot("__snapshots__/mcp-contract.json");
    } finally {
      await created.server.close();
      created.close();
      connection.close();
    }
  });
});

type RequestResult = JSONRPCResultResponse["result"];

type PendingRequest = {
  reject: (error: Error) => void;
  resolve: (result: RequestResult) => void;
};

function createInMemoryClient() {
  const pending = new Map<string | number, PendingRequest>();
  let nextId = 1;

  const serverTransport: Transport = {
    async close() {
      serverTransport.onclose?.();
    },
    async send(message) {
      if (isJSONRPCResultResponse(message)) {
        pending.get(message.id)?.resolve(message.result);
        pending.delete(message.id);
      } else if (isJSONRPCErrorResponse(message) && message.id !== undefined) {
        pending.get(message.id)?.reject(new Error(message.error.message));
        pending.delete(message.id);
      }
    },
    async start() {},
  };

  function deliver(message: JSONRPCMessage): void {
    serverTransport.onmessage?.(message);
  }

  return {
    notify(method: string): void {
      deliver({ jsonrpc: "2.0", method });
    },
    request(method: string, params?: JSONRPCRequest["params"]): Promise<RequestResult> {
      const id = nextId++;

      return new Promise((resolve, reject) => {
        pending.set(id, { reject, resolve });
        deliver({ id, jsonrpc: "2.0", method, params });
      });
    },
    serverTransport,
  };
}
