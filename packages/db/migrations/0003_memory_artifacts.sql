-- Store raw source artifacts as provenance for draft memory candidates.
-- Rollback: drop idx_memory_artifacts_source_type, idx_memory_artifacts_created_at,
-- idx_memory_artifacts_team_project, and memory_artifacts.

CREATE TABLE IF NOT EXISTS memory_artifacts (
  id TEXT PRIMARY KEY,
  source_type TEXT NOT NULL,
  title TEXT NOT NULL,
  raw_text_path TEXT NOT NULL,
  content_hash TEXT,
  team_id TEXT NOT NULL,
  project_id TEXT,
  suggested_visibility TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_memory_artifacts_team_project
ON memory_artifacts(team_id, project_id);

CREATE INDEX IF NOT EXISTS idx_memory_artifacts_created_at
ON memory_artifacts(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_memory_artifacts_source_type
ON memory_artifacts(source_type);
