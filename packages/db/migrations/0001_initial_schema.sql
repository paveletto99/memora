-- Core SQLite MVP schema from docs/retrieval.md.
-- Rollback: drop triggers, indices, memory_chunks_fts, memory_chunks, and memories.

CREATE TABLE IF NOT EXISTS memories (
  id TEXT PRIMARY KEY,

  type TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  body TEXT NOT NULL,

  team_id TEXT NOT NULL,
  project_id TEXT,

  source_artifact_id TEXT,
  source_span TEXT,

  visibility TEXT NOT NULL,
  status TEXT NOT NULL,
  confidence TEXT,

  supersedes_memory_id TEXT,
  expires_at TEXT,

  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS memory_chunks (
  id TEXT PRIMARY KEY,
  memory_id TEXT NOT NULL,

  team_id TEXT NOT NULL,
  project_id TEXT,

  chunk_text TEXT NOT NULL,
  chunk_index INTEGER NOT NULL,

  memory_type TEXT NOT NULL,
  memory_status TEXT NOT NULL,

  token_count INTEGER,

  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,

  FOREIGN KEY(memory_id) REFERENCES memories(id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_memory_chunks_memory_chunk_index
ON memory_chunks(memory_id, chunk_index);

CREATE VIRTUAL TABLE IF NOT EXISTS memory_chunks_fts
USING fts5(
  chunk_text,
  title,
  memory_type,
  team_id,
  project_id
);

CREATE TRIGGER IF NOT EXISTS memory_chunks_ai
AFTER INSERT ON memory_chunks
BEGIN
  INSERT INTO memory_chunks_fts(rowid, chunk_text, title, memory_type, team_id, project_id)
  SELECT
    NEW.rowid,
    NEW.chunk_text,
    memories.title,
    NEW.memory_type,
    NEW.team_id,
    COALESCE(NEW.project_id, '')
  FROM memories
  WHERE memories.id = NEW.memory_id;
END;

CREATE TRIGGER IF NOT EXISTS memory_chunks_ad
AFTER DELETE ON memory_chunks
BEGIN
  INSERT INTO memory_chunks_fts(memory_chunks_fts, rowid, chunk_text, title, memory_type, team_id, project_id)
  SELECT
    'delete',
    OLD.rowid,
    OLD.chunk_text,
    memories.title,
    OLD.memory_type,
    OLD.team_id,
    COALESCE(OLD.project_id, '')
  FROM memories
  WHERE memories.id = OLD.memory_id;
END;

CREATE TRIGGER IF NOT EXISTS memory_chunks_au
AFTER UPDATE ON memory_chunks
BEGIN
  INSERT INTO memory_chunks_fts(memory_chunks_fts, rowid, chunk_text, title, memory_type, team_id, project_id)
  SELECT
    'delete',
    OLD.rowid,
    OLD.chunk_text,
    memories.title,
    OLD.memory_type,
    OLD.team_id,
    COALESCE(OLD.project_id, '')
  FROM memories
  WHERE memories.id = OLD.memory_id;

  INSERT INTO memory_chunks_fts(rowid, chunk_text, title, memory_type, team_id, project_id)
  SELECT
    NEW.rowid,
    NEW.chunk_text,
    memories.title,
    NEW.memory_type,
    NEW.team_id,
    COALESCE(NEW.project_id, '')
  FROM memories
  WHERE memories.id = NEW.memory_id;
END;

CREATE TRIGGER IF NOT EXISTS memories_au_title
AFTER UPDATE OF title ON memories
BEGIN
  INSERT INTO memory_chunks_fts(memory_chunks_fts, rowid, chunk_text, title, memory_type, team_id, project_id)
  SELECT
    'delete',
    memory_chunks.rowid,
    memory_chunks.chunk_text,
    OLD.title,
    memory_chunks.memory_type,
    memory_chunks.team_id,
    COALESCE(memory_chunks.project_id, '')
  FROM memory_chunks
  WHERE memory_chunks.memory_id = OLD.id;

  INSERT INTO memory_chunks_fts(rowid, chunk_text, title, memory_type, team_id, project_id)
  SELECT
    memory_chunks.rowid,
    memory_chunks.chunk_text,
    NEW.title,
    memory_chunks.memory_type,
    memory_chunks.team_id,
    COALESCE(memory_chunks.project_id, '')
  FROM memory_chunks
  WHERE memory_chunks.memory_id = NEW.id;
END;
