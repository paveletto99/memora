import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { PersistedMemoryArtifact } from "@memora/db";
import { Context, Effect, Layer } from "effect";
import { ArtifactTextStoreError } from "./errors.js";

/** A Promise-based artifact text store, the form createMemoraWorkerServices accepts. */
export type ArtifactTextStore = {
  readArtifactText(artifact: PersistedMemoryArtifact): string | Promise<string>;
  writeArtifactText?(input: WriteArtifactTextInput): void | Promise<void>;
};

export type WriteArtifactTextInput = {
  rawTextPath: string;
  text: string;
};

export type ArtifactTextStorageShape = {
  readonly readArtifactText: (artifact: PersistedMemoryArtifact) => Effect.Effect<string, ArtifactTextStoreError>;
  /** Absent when the storage is read-only, in which case ingesting an artifact with raw text fails. */
  readonly writeArtifactText?: (input: WriteArtifactTextInput) => Effect.Effect<void, ArtifactTextStoreError>;
};

/** The raw text of memory artifacts, addressed by each artifact's `rawTextPath`. */
export class ArtifactTextStorage extends Context.Service<ArtifactTextStorage, ArtifactTextStorageShape>()(
  "@memora/worker/ArtifactTextStorage",
) {
  /**
   * Files under `rootDirectory`, read and written as UTF-8. An absolute `rawTextPath` is used as it
   * is, and writing creates missing directories.
   */
  static fileSystemLayer(rootDirectory: string): Layer.Layer<ArtifactTextStorage> {
    const resolvePath = (rawTextPath: string): string =>
      path.isAbsolute(rawTextPath) ? rawTextPath : path.resolve(rootDirectory, rawTextPath);

    return Layer.succeed(
      ArtifactTextStorage,
      ArtifactTextStorage.of({
        readArtifactText: Effect.fn("ArtifactTextStorage.readArtifactText")(function* (
          artifact: PersistedMemoryArtifact,
        ) {
          return yield* tryStore("readArtifactText", artifact.rawTextPath, () =>
            readFile(resolvePath(artifact.rawTextPath), "utf8"),
          );
        }),
        writeArtifactText: Effect.fn("ArtifactTextStorage.writeArtifactText")(function* (
          input: WriteArtifactTextInput,
        ) {
          const artifactPath = resolvePath(input.rawTextPath);

          yield* tryStore("writeArtifactText", input.rawTextPath, async () => {
            await mkdir(path.dirname(artifactPath), { recursive: true });
            await writeFile(artifactPath, input.text, "utf8");
          });
        }),
      }),
    );
  }

  /** Serves a Promise-based store, such as the one createMemoraWorkerServices receives. */
  static layerFromStore(store: ArtifactTextStore): Layer.Layer<ArtifactTextStorage> {
    return Layer.succeed(
      ArtifactTextStorage,
      ArtifactTextStorage.of({
        readArtifactText: Effect.fn("ArtifactTextStorage.readArtifactText")(function* (
          artifact: PersistedMemoryArtifact,
        ) {
          return yield* tryStore("readArtifactText", artifact.rawTextPath, () => store.readArtifactText(artifact));
        }),
        writeArtifactText:
          store.writeArtifactText === undefined
            ? undefined
            : Effect.fn("ArtifactTextStorage.writeArtifactText")(function* (input: WriteArtifactTextInput) {
                yield* tryStore("writeArtifactText", input.rawTextPath, () => store.writeArtifactText?.(input));
              }),
      }),
    );
  }
}

function tryStore<A>(
  operation: ArtifactTextStoreError["operation"],
  rawTextPath: string,
  run: () => A | PromiseLike<A>,
): Effect.Effect<A, ArtifactTextStoreError> {
  return Effect.tryPromise({
    try: () => Promise.try(run),
    catch: (cause) => new ArtifactTextStoreError({ cause, operation, rawTextPath }),
  });
}
