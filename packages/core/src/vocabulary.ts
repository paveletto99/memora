import { Schema } from "effect";

// Vocabularies shared by every package. This module imports only effect/Schema so the web UI can
// use it. Keep the array order stable: the GraphQL enums and MCP JSON schemas are generated from
// these arrays and their output is snapshotted.

export const MEMORY_TYPES = [
  "decision",
  "procedure",
  "project_fact",
  "coding_convention",
  "failure_lesson",
  "prompt_pattern",
  "skill_candidate",
  "open_question",
] as const;
export const MemoryType = Schema.Literals(MEMORY_TYPES);
export type MemoryType = typeof MemoryType.Type;

export const MEMORY_STATUSES = ["draft", "approved", "deprecated", "rejected"] as const;
export const MemoryStatus = Schema.Literals(MEMORY_STATUSES);
export type MemoryStatus = typeof MemoryStatus.Type;

// Statuses a memory can have when retrieval returns it: approved, or deprecated when the caller
// includes deprecated memory. Drafts and rejected memories are never returned to agents.
export const RETRIEVED_MEMORY_STATUSES = ["approved", "deprecated"] as const satisfies ReadonlyArray<MemoryStatus>;
export const RetrievedMemoryStatus = Schema.Literals(RETRIEVED_MEMORY_STATUSES);
export type RetrievedMemoryStatus = typeof RetrievedMemoryStatus.Type;
export const isRetrievedMemoryStatus = Schema.is(RetrievedMemoryStatus);

export const MEMORY_VISIBILITIES = ["private", "team", "org"] as const;
export const MemoryVisibility = Schema.Literals(MEMORY_VISIBILITIES);
export type MemoryVisibility = typeof MemoryVisibility.Type;

export const MEMORY_CONFIDENCES = ["low", "medium", "high"] as const;
export const MemoryConfidence = Schema.Literals(MEMORY_CONFIDENCES);
export type MemoryConfidence = typeof MemoryConfidence.Type;

export const MEMORY_ARTIFACT_SOURCE_TYPES = ["llm_thread", "markdown", "document", "manual_note"] as const;
export const MemoryArtifactSourceType = Schema.Literals(MEMORY_ARTIFACT_SOURCE_TYPES);
export type MemoryArtifactSourceType = typeof MemoryArtifactSourceType.Type;

export const SKILL_STATUSES = ["draft", "approved", "deprecated", "rejected"] as const;
export const SkillStatus = Schema.Literals(SKILL_STATUSES);
export type SkillStatus = typeof SkillStatus.Type;

export const MEMORY_CONFLICT_TYPES = [
  "contradictory_decision",
  "superseded_memory",
  "scope_mismatch",
  "stale_memory",
  "ambiguous_guidance",
] as const;
export const MemoryConflictType = Schema.Literals(MEMORY_CONFLICT_TYPES);
export type MemoryConflictType = typeof MemoryConflictType.Type;

export const MEMORY_CONFLICT_SEVERITIES = ["low", "medium", "high"] as const;
export const MemoryConflictSeverity = Schema.Literals(MEMORY_CONFLICT_SEVERITIES);
export type MemoryConflictSeverity = typeof MemoryConflictSeverity.Type;

export const MEMORY_CONFLICT_STATUSES = ["open", "resolved", "dismissed"] as const;
export const MemoryConflictStatus = Schema.Literals(MEMORY_CONFLICT_STATUSES);
export type MemoryConflictStatus = typeof MemoryConflictStatus.Type;

export const AUDIT_ACTIONS = [
  "memory_artifact_created",
  "memory_candidate_created",
  "memory_candidate_approved",
  "memory_candidate_rejected",
  "memory_deprecated",
  "memory_visibility_changed",
  "skill_candidate_created",
  "skill_version_created",
  "skill_approved",
  "skill_rejected",
  "skill_deprecated",
  "retrieval_trace_created",
  "job_run_created",
  "job_run_updated",
] as const;
export const AuditAction = Schema.Literals(AUDIT_ACTIONS);
export type AuditAction = typeof AuditAction.Type;

export const AUDIT_TARGET_TYPES = ["memory_artifact", "memory", "skill", "retrieval_trace", "job_run"] as const;
export const AuditTargetType = Schema.Literals(AUDIT_TARGET_TYPES);
export type AuditTargetType = typeof AuditTargetType.Type;

export const JOB_RUN_TYPES = [
  "artifact_ingestion",
  "memory_candidate_extraction",
  "memory_chunking",
  "embedding_generation",
  "lexical_indexing",
  "vector_indexing",
  "conflict_detection",
  "retrieval_evaluation",
  "skill_candidate_generation",
] as const;
export const JobRunType = Schema.Literals(JOB_RUN_TYPES);
export type JobRunType = typeof JobRunType.Type;

export const JOB_RUN_STATUSES = ["queued", "running", "succeeded", "failed", "canceled"] as const;
export const JobRunStatus = Schema.Literals(JOB_RUN_STATUSES);
export type JobRunStatus = typeof JobRunStatus.Type;
