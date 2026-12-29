import { describe, expect, it } from "@effect/vitest";
import { ConfigProvider, Effect } from "effect";
import { parseCliOptions } from "./cliProgram.js";
import { environmentCliOptions, environmentConfigProvider } from "./config.js";
import type { CliOptions } from "./config.js";

const DEFAULTS: CliOptions = { host: "127.0.0.1", mode: "stdio", port: 5173 };

describe("parseCliOptions", () => {
  it("keeps the environment's options without flags", () => {
    expect(parseCliOptions([], { host: "0.0.0.0", mode: "http", port: 8080 })).toEqual({
      host: "0.0.0.0",
      mode: "http",
      port: 8080,
    });
  });

  it("selects the transport with http, --http, stdio, and --transport", () => {
    expect(parseCliOptions(["http"], DEFAULTS).mode).toBe("http");
    expect(parseCliOptions(["--http"], DEFAULTS).mode).toBe("http");
    expect(parseCliOptions(["--http", "stdio"], DEFAULTS).mode).toBe("stdio");
    expect(parseCliOptions(["--transport", "http"], DEFAULTS).mode).toBe("http");
    expect(parseCliOptions(["--transport=http", "--transport=stdio"], DEFAULTS).mode).toBe("stdio");
  });

  it("ignores an invalid transport and reads the value after --transport as an argument", () => {
    expect(parseCliOptions(["--transport=sse"], DEFAULTS).mode).toBe("stdio");
    expect(parseCliOptions(["--transport", "sse"], DEFAULTS).mode).toBe("stdio");
    expect(parseCliOptions(["--transport"], DEFAULTS).mode).toBe("stdio");
    expect(parseCliOptions(["--transport", "--http"], DEFAULTS).mode).toBe("http");
  });

  it("reads --port as parseInt does and ignores a port that is not a number", () => {
    expect(parseCliOptions(["--port", "8080"], DEFAULTS).port).toBe(8080);
    expect(parseCliOptions(["--port=9090"], DEFAULTS).port).toBe(9090);
    expect(parseCliOptions(["--port=12ab"], DEFAULTS).port).toBe(12);
    expect(parseCliOptions(["--port", "abc"], DEFAULTS).port).toBe(5173);
    expect(parseCliOptions(["--port="], DEFAULTS).port).toBe(5173);
    expect(parseCliOptions(["--port"], DEFAULTS).port).toBe(5173);
  });

  it("takes whatever follows --host as the host", () => {
    expect(parseCliOptions(["--host", "0.0.0.0"], DEFAULTS).host).toBe("0.0.0.0");
    expect(parseCliOptions(["--host=::1"], DEFAULTS).host).toBe("::1");
    expect(parseCliOptions(["--host", "--port=1"], DEFAULTS)).toEqual({ ...DEFAULTS, host: "--port=1" });
    expect(parseCliOptions(["--host"], DEFAULTS).host).toBe("127.0.0.1");
  });

  it("lets a later flag win and ignores unknown arguments", () => {
    expect(parseCliOptions(["--port=1", "--verbose", "--port", "2", "extra"], DEFAULTS)).toEqual({
      ...DEFAULTS,
      port: 2,
    });
  });

  it.effect("applies the flags over the options from the environment", () =>
    Effect.gen(function* () {
      const environment = yield* environmentCliOptions.pipe(
        Effect.provide(
          ConfigProvider.layer(
            environmentConfigProvider({
              MEMORA_MCP_HOST: "0.0.0.0",
              MEMORA_MCP_PORT: "not-a-port",
              MEMORA_MCP_TRANSPORT: "http",
            }),
          ),
        ),
      );

      expect(parseCliOptions(["stdio", "--port=9090"], environment)).toEqual({
        host: "0.0.0.0",
        mode: "stdio",
        port: 9090,
      });
      expect(parseCliOptions([], environment)).toEqual({ host: "0.0.0.0", mode: "http", port: Number.NaN });
    }),
  );
});
