import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { ValidationError } from "@memora/core/domain";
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
   * Files under `rootDirectory`, read and written as UTF-8; writing creates missing directories.
   * Artifact paths come from API callers and job metadata, so a `rawTextPath` that resolves outside
   * the root, relative or absolute, fails with a ValidationError cause before any file is touched.
   * The check is on the path: a symbolic link inside the root can still lead elsewhere.
   */
  static fileSystemLayer(rootDirectory: string): Layer.Layer<ArtifactTextStorage> {
    const root = path.resolve(rootDirectory);
    const resolvePath = (
      operation: ArtifactTextStoreError["operation"],
      rawTextPath: string,
    ): Effect.Effect<string, ArtifactTextStoreError> => {
      const artifactPath = path.resolve(root, rawTextPath);
      const pathFromRoot = path.relative(root, artifactPath);
      const isInsideRoot =
        pathFromRoot.length > 0 &&
        pathFromRoot !== ".." &&
        !pathFromRoot.startsWith(`..${path.sep}`) &&
        !path.isAbsolute(pathFromRoot);

      return isInsideRoot
        ? Effect.succeed(artifactPath)
        : Effect.fail(
            new ArtifactTextStoreError({
              cause: new ValidationError({ message: `Artifact path ${rawTextPath} is outside the artifact root.` }),
              operation,
              rawTextPath,
            }),
          );
    };

    return Layer.succeed(
      ArtifactTextStorage,
      ArtifactTextStorage.of({
        readArtifactText: Effect.fn("ArtifactTextStorage.readArtifactText")(function* (
          artifact: PersistedMemoryArtifact,
        ) {
          const artifactPath = yield* resolvePath("readArtifactText", artifact.rawTextPath);

          return yield* tryStore("readArtifactText", artifact.rawTextPath, () => readFile(artifactPath, "utf8"));
        }),
        writeArtifactText: Effect.fn("ArtifactTextStorage.writeArtifactText")(function* (
          input: WriteArtifactTextInput,
        ) {
          const artifactPath = yield* resolvePath("writeArtifactText", input.rawTextPath);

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
