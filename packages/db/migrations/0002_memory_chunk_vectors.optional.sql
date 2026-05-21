-- Optional sqlite-vec schema from docs/retrieval.md.
-- Requires a SQLite runtime with the vec0 extension loaded before applying.
-- Rollback: drop memory_chunk_vectors.

CREATE VIRTUAL TABLE IF NOT EXISTS memory_chunk_vectors
USING vec0(
  chunk_id TEXT PRIMARY KEY,
  team_id TEXT PARTITION KEY,
  project_id TEXT,
  embedding_model TEXT,
  embedding_dimension INTEGER,
  vector_created_at TEXT,
  embedding FLOAT[1536]
);
