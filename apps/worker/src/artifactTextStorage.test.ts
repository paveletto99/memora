import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assert, describe, expect, it } from "@effect/vitest";
import type { PersistedMemoryArtifact } from "@memora/db";
import { Effect } from "effect";
import { ArtifactTextStorage } from "./artifactTextStorage.js";

const TIMESTAMP = "2026-05-28T10:00:00.000Z";

const temporaryDirectory = Effect.acquireRelease(
  Effect.promise(() => mkdtemp(join(tmpdir(), "memora-worker-artifacts-"))),
  (directory) => Effect.promise(() => rm(directory, { force: true, recursive: true })),
);

describe("ArtifactTextStorage.fileSystemLayer", () => {
  it.effect("writes relative paths under the root directory, creating directories, and reads them back", () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectory;
      const storage = yield* ArtifactTextStorage.pipe(Effect.provide(ArtifactTextStorage.fileSystemLayer(root)));
      const absolutePath = join(root, "absolute.md");
      assert.isDefined(storage.writeArtifactText);

      yield* storage.writeArtifactText({ rawTextPath: "artifacts/team-1/global/artifact-1.md", text: "Relative text" });
      yield* storage.writeArtifactText({ rawTextPath: absolutePath, text: "Absolute text" });

      expect(yield* Effect.promise(() => readFile(join(root, "artifacts/team-1/global/artifact-1.md"), "utf8"))).toBe(
        "Relative text",
      );
      expect(yield* storage.readArtifactText(artifactAt("artifacts/team-1/global/artifact-1.md"))).toBe(
        "Relative text",
      );
      expect(yield* storage.readArtifactText(artifactAt(absolutePath))).toBe("Absolute text");
    }),
  );

  it.effect("fails with an ArtifactTextStoreError carrying the file system error", () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectory;
      const storage = yield* ArtifactTextStorage.pipe(Effect.provide(ArtifactTextStorage.fileSystemLayer(root)));

      const error = yield* storage.readArtifactText(artifactAt("missing.md")).pipe(Effect.flip);

      expect(error).toMatchObject({
        _tag: "ArtifactTextStoreError",
        cause: expect.objectContaining({ code: "ENOENT" }),
        operation: "readArtifactText",
        rawTextPath: "missing.md",
      });
    }),
  );
});

describe("ArtifactTextStorage.layerFromStore", () => {
  it.effect("serves the store's text and wraps what it throws", () =>
    Effect.gen(function* () {
      const failure = new Error("store unavailable");
      const storage = yield* ArtifactTextStorage.pipe(
        Effect.provide(
          ArtifactTextStorage.layerFromStore({
            readArtifactText(artifact) {
              if (artifact.rawTextPath === "broken.md") {
                throw failure;
              }

              return Promise.resolve(`text of ${artifact.rawTextPath}`);
            },
          }),
        ),
      );

      expect(yield* storage.readArtifactText(artifactAt("a.md"))).toBe("text of a.md");
      expect(yield* storage.readArtifactText(artifactAt("broken.md")).pipe(Effect.flip)).toMatchObject({
        _tag: "ArtifactTextStoreError",
        cause: failure,
        operation: "readArtifactText",
        rawTextPath: "broken.md",
      });
      expect(storage.writeArtifactText).toBeUndefined();
    }),
  );
});

function artifactAt(rawTextPath: string): PersistedMemoryArtifact {
  return {
    createdAt: TIMESTAMP,
    createdBy: "user-1",
    id: "artifact-1",
    rawTextPath,
    sourceType: "llm_thread",
    suggestedVisibility: "team",
    teamId: "team-1",
    title: "Artifact",
    updatedAt: TIMESTAMP,
  };
}
