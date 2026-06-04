-- Add safe diagnostic metadata to retrieval traces.
-- Rollback: rebuild retrieval_traces without metadata_json if the diagnostic metadata is no longer needed.

ALTER TABLE retrieval_traces ADD COLUMN metadata_json TEXT;
