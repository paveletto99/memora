-- Add durable records for review metadata, skills, audit events, retrieval traces,
-- memory conflicts, and worker job state.
-- Rollback: drop indexes/tables added here and rebuild memories without the review columns.

ALTER TABLE memories ADD COLUMN reviewed_by TEXT;
ALTER TABLE memories ADD COLUMN reviewed_at TEXT;
ALTER TABLE memories ADD COLUMN review_notes TEXT;

CREATE TABLE IF NOT EXISTS skills (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  version TEXT NOT NULL,
  description TEXT NOT NULL,
  prompt_template TEXT NOT NULL,
  required_tools_json TEXT NOT NULL,
  source_memory_ids_json TEXT NOT NULL,
  owner_team_id TEXT NOT NULL,
  project_id TEXT,
  status TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  approved_by TEXT,
  approved_at TEXT,
  deprecated_at TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_skills_owner_name_version
ON skills(owner_team_id, name, version);

CREATE INDEX IF NOT EXISTS idx_skills_owner_project_status
ON skills(owner_team_id, project_id, status);

CREATE TABLE IF NOT EXISTS audit_events (
  id TEXT PRIMARY KEY,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  actor_user_id TEXT NOT NULL,
  team_id TEXT NOT NULL,
  project_id TEXT,
  created_at TEXT NOT NULL,
  metadata_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_audit_events_team_created
ON audit_events(team_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_events_target
ON audit_events(target_type, target_id);

CREATE TABLE IF NOT EXISTS retrieval_traces (
  id TEXT PRIMARY KEY,
  query TEXT NOT NULL,
  caller_user_id TEXT NOT NULL,
  team_id TEXT NOT NULL,
  project_ids_json TEXT,
  lexical_result_ids_json TEXT NOT NULL,
  dense_result_ids_json TEXT NOT NULL,
  fused_result_ids_json TEXT NOT NULL,
  final_memory_ids_json TEXT NOT NULL,
  omitted_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_retrieval_traces_team_created
ON retrieval_traces(team_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_retrieval_traces_caller
ON retrieval_traces(caller_user_id);

CREATE TABLE IF NOT EXISTS memory_conflicts (
  id TEXT PRIMARY KEY,
  memory_a_id TEXT NOT NULL,
  memory_b_id TEXT NOT NULL,
  conflict_type TEXT NOT NULL,
  severity TEXT NOT NULL,
  explanation TEXT NOT NULL,
  status TEXT NOT NULL,
  team_id TEXT NOT NULL,
  project_id TEXT,
  detected_at TEXT NOT NULL,
  resolved_by TEXT,
  resolved_at TEXT,
  resolution_notes TEXT,
  FOREIGN KEY(memory_a_id) REFERENCES memories(id),
  FOREIGN KEY(memory_b_id) REFERENCES memories(id)
);

CREATE INDEX IF NOT EXISTS idx_memory_conflicts_team_project_status
ON memory_conflicts(team_id, project_id, status);

CREATE INDEX IF NOT EXISTS idx_memory_conflicts_memory_a
ON memory_conflicts(memory_a_id);

CREATE INDEX IF NOT EXISTS idx_memory_conflicts_memory_b
ON memory_conflicts(memory_b_id);

CREATE TABLE IF NOT EXISTS job_runs (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  status TEXT NOT NULL,
  team_id TEXT NOT NULL,
  project_id TEXT,
  source_artifact_id TEXT,
  memory_id TEXT,
  skill_id TEXT,
  created_by TEXT,
  queued_at TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT,
  attempts INTEGER NOT NULL,
  max_attempts INTEGER NOT NULL,
  error_message TEXT,
  metadata_json TEXT,
  FOREIGN KEY(source_artifact_id) REFERENCES memory_artifacts(id),
  FOREIGN KEY(memory_id) REFERENCES memories(id),
  FOREIGN KEY(skill_id) REFERENCES skills(id)
);

CREATE INDEX IF NOT EXISTS idx_job_runs_team_status
ON job_runs(team_id, status);

CREATE INDEX IF NOT EXISTS idx_job_runs_type_status
ON job_runs(type, status);

CREATE INDEX IF NOT EXISTS idx_job_runs_source_artifact
ON job_runs(source_artifact_id);
