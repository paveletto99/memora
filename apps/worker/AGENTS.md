# apps/worker

- Jobs must be safe to replay: check for existing outputs before writing, as `chunkMemory` does with `already_chunked`.
- Changing the embedding model or dimension means re-embedding every chunk, never mixing vectors from two models.
