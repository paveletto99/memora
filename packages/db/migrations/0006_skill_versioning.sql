-- Add explicit skill version lineage and review metadata.
-- Rollback: rebuild the skills table without these columns and recreate skill indexes.

ALTER TABLE skills ADD COLUMN parent_skill_id TEXT;
ALTER TABLE skills ADD COLUMN supersedes_skill_id TEXT;
ALTER TABLE skills ADD COLUMN review_notes TEXT;
ALTER TABLE skills ADD COLUMN is_latest_approved INTEGER NOT NULL DEFAULT 0;

UPDATE skills
SET parent_skill_id = id
WHERE parent_skill_id IS NULL;

UPDATE skills
SET is_latest_approved = CASE WHEN status = 'approved' THEN 1 ELSE 0 END;

CREATE INDEX IF NOT EXISTS idx_skills_owner_parent_updated
ON skills(owner_team_id, parent_skill_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_skills_owner_latest_approved
ON skills(owner_team_id, name, is_latest_approved);
