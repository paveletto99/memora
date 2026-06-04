import { z } from "zod";

export const ARTIFACT_SOURCE_TYPES = ["llm_thread", "markdown", "document", "manual_note"] as const;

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
export const MEMORY_VISIBILITIES = ["private", "team", "org"] as const;
export const MEMORY_STATUSES = ["draft", "approved", "deprecated", "rejected"] as const;
export const MEMORY_CONFIDENCES = ["low", "medium", "high"] as const;
export const SKILL_STATUSES = ["draft", "approved", "deprecated", "rejected"] as const;
export const CONFLICT_TYPES = [
  "contradictory_decision",
  "superseded_memory",
  "scope_mismatch",
  "stale_memory",
  "ambiguous_guidance",
] as const;
export const CONFLICT_SEVERITIES = ["low", "medium", "high"] as const;
export const CONFLICT_STATUSES = ["open", "resolved", "dismissed"] as const;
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
export const AUDIT_TARGET_TYPES = ["memory_artifact", "memory", "skill", "retrieval_trace", "job_run"] as const;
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
export const JOB_RUN_STATUSES = ["queued", "running", "succeeded", "failed", "canceled"] as const;
export const MEMORA_ERROR_CODES = [
  "ValidationError",
  "UnauthorizedError",
  "NotFoundError",
  "InvalidStateError",
  "ConflictError",
  "InternalError",
] as const;

export const nonEmptyStringSchema = z.string().trim().min(1);

export const memoryArtifactSourceTypeSchema = z.enum(ARTIFACT_SOURCE_TYPES);
export const memoryTypeSchema = z.enum(MEMORY_TYPES);
export const memoryVisibilitySchema = z.enum(MEMORY_VISIBILITIES);
export const memoryStatusSchema = z.enum(MEMORY_STATUSES);
export const memoryConfidenceSchema = z.enum(MEMORY_CONFIDENCES);
export const skillStatusSchema = z.enum(SKILL_STATUSES);
export const conflictTypeSchema = z.enum(CONFLICT_TYPES);
export const conflictSeveritySchema = z.enum(CONFLICT_SEVERITIES);
export const conflictStatusSchema = z.enum(CONFLICT_STATUSES);
export const auditActionSchema = z.enum(AUDIT_ACTIONS);
export const auditTargetTypeSchema = z.enum(AUDIT_TARGET_TYPES);
export const jobRunTypeSchema = z.enum(JOB_RUN_TYPES);
export const jobRunStatusSchema = z.enum(JOB_RUN_STATUSES);
export const memoraErrorCodeSchema = z.enum(MEMORA_ERROR_CODES);
export const memoryIdentifierSchema = nonEmptyStringSchema;

const metadataSchema = z.record(z.string(), z.unknown());

export const memoryArtifactSchema = z.object({
  contentHash: nonEmptyStringSchema.optional(),
  createdAt: nonEmptyStringSchema,
  createdBy: nonEmptyStringSchema,
  id: nonEmptyStringSchema,
  projectId: nonEmptyStringSchema.optional(),
  rawTextPath: nonEmptyStringSchema,
  sourceType: memoryArtifactSourceTypeSchema,
  suggestedVisibility: memoryVisibilitySchema,
  teamId: nonEmptyStringSchema,
  title: nonEmptyStringSchema,
  updatedAt: nonEmptyStringSchema,
});

export const skillSchema = z.object({
  approvedAt: nonEmptyStringSchema.optional(),
  approvedBy: nonEmptyStringSchema.optional(),
  createdAt: nonEmptyStringSchema,
  createdBy: nonEmptyStringSchema,
  deprecatedAt: nonEmptyStringSchema.optional(),
  description: nonEmptyStringSchema,
  id: nonEmptyStringSchema,
  isLatestApproved: z.boolean().optional(),
  name: nonEmptyStringSchema,
  ownerTeamId: nonEmptyStringSchema,
  parentSkillId: nonEmptyStringSchema.optional(),
  projectId: nonEmptyStringSchema.optional(),
  promptTemplate: nonEmptyStringSchema,
  requiredTools: z.array(nonEmptyStringSchema),
  reviewNotes: nonEmptyStringSchema.optional(),
  sourceMemoryIds: z.array(nonEmptyStringSchema),
  status: skillStatusSchema,
  supersedesSkillId: nonEmptyStringSchema.optional(),
  updatedAt: nonEmptyStringSchema,
  version: nonEmptyStringSchema,
});

export const auditEventSchema = z.object({
  action: auditActionSchema,
  actorUserId: nonEmptyStringSchema,
  createdAt: nonEmptyStringSchema,
  id: nonEmptyStringSchema,
  metadata: metadataSchema.optional(),
  projectId: nonEmptyStringSchema.optional(),
  targetId: nonEmptyStringSchema,
  targetType: auditTargetTypeSchema,
  teamId: nonEmptyStringSchema,
});

export const retrievalTraceSchema = z.object({
  callerUserId: nonEmptyStringSchema,
  createdAt: nonEmptyStringSchema,
  denseResultIds: z.array(nonEmptyStringSchema),
  finalMemoryIds: z.array(nonEmptyStringSchema),
  fusedResultIds: z.array(nonEmptyStringSchema),
  id: nonEmptyStringSchema,
  lexicalResultIds: z.array(nonEmptyStringSchema),
  metadata: z
    .object({
      denseResultCount: z.number().int().min(0).optional(),
      denseWeight: z.number().min(0).optional(),
      exactnessScore: z.number().min(0).optional(),
      finalMemoryCount: z.number().int().min(0).optional(),
      fusedResultCount: z.number().int().min(0).optional(),
      intent: nonEmptyStringSchema.optional(),
      lexicalResultCount: z.number().int().min(0).optional(),
      lexicalWeight: z.number().min(0).optional(),
      semanticScore: z.number().min(0).optional(),
    })
    .optional(),
  omitted: z.object({
    duplicate: z.number().int().min(0),
    lowScore: z.number().int().min(0),
    stale: z.number().int().min(0),
    unauthorized: z.number().int().min(0),
  }),
  projectIds: z.array(nonEmptyStringSchema).optional(),
  query: nonEmptyStringSchema,
  teamId: nonEmptyStringSchema,
});

export const jobRunSchema = z.object({
  attempts: z.number().int().min(0),
  createdBy: nonEmptyStringSchema.optional(),
  errorMessage: nonEmptyStringSchema.optional(),
  finishedAt: nonEmptyStringSchema.optional(),
  id: nonEmptyStringSchema,
  maxAttempts: z.number().int().min(1),
  memoryId: nonEmptyStringSchema.optional(),
  metadata: metadataSchema.optional(),
  projectId: nonEmptyStringSchema.optional(),
  queuedAt: nonEmptyStringSchema,
  skillId: nonEmptyStringSchema.optional(),
  sourceArtifactId: nonEmptyStringSchema.optional(),
  startedAt: nonEmptyStringSchema.optional(),
  status: jobRunStatusSchema,
  teamId: nonEmptyStringSchema,
  type: jobRunTypeSchema,
});

export type MemoryArtifactSourceType = z.infer<typeof memoryArtifactSourceTypeSchema>;
export type MemoryType = z.infer<typeof memoryTypeSchema>;
export type MemoryVisibility = z.infer<typeof memoryVisibilitySchema>;
export type MemoryStatus = z.infer<typeof memoryStatusSchema>;
export type MemoryConfidence = z.infer<typeof memoryConfidenceSchema>;
export type SkillStatus = z.infer<typeof skillStatusSchema>;
export type ConflictType = z.infer<typeof conflictTypeSchema>;
export type ConflictSeverity = z.infer<typeof conflictSeveritySchema>;
export type ConflictStatus = z.infer<typeof conflictStatusSchema>;
export type AuditAction = z.infer<typeof auditActionSchema>;
export type AuditTargetType = z.infer<typeof auditTargetTypeSchema>;
export type JobRunType = z.infer<typeof jobRunTypeSchema>;
export type JobRunStatus = z.infer<typeof jobRunStatusSchema>;
export type MemoraErrorCode = z.infer<typeof memoraErrorCodeSchema>;
export type MemoryArtifact = z.infer<typeof memoryArtifactSchema>;
export type Skill = z.infer<typeof skillSchema>;
export type AuditEvent = z.infer<typeof auditEventSchema>;
export type RetrievalTrace = z.infer<typeof retrievalTraceSchema>;
export type JobRun = z.infer<typeof jobRunSchema>;
