import { z } from "zod";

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
export const CONFLICT_TYPES = [
  "contradictory_decision",
  "superseded_memory",
  "scope_mismatch",
  "stale_memory",
  "ambiguous_guidance",
] as const;
export const CONFLICT_SEVERITIES = ["low", "medium", "high"] as const;

export const nonEmptyStringSchema = z.string().trim().min(1);

export const memoryTypeSchema = z.enum(MEMORY_TYPES);
export const memoryVisibilitySchema = z.enum(MEMORY_VISIBILITIES);
export const memoryStatusSchema = z.enum(MEMORY_STATUSES);
export const memoryConfidenceSchema = z.enum(MEMORY_CONFIDENCES);
export const conflictTypeSchema = z.enum(CONFLICT_TYPES);
export const conflictSeveritySchema = z.enum(CONFLICT_SEVERITIES);
export const memoryIdentifierSchema = nonEmptyStringSchema;

export type MemoryType = z.infer<typeof memoryTypeSchema>;
export type MemoryVisibility = z.infer<typeof memoryVisibilitySchema>;
export type MemoryStatus = z.infer<typeof memoryStatusSchema>;
export type MemoryConfidence = z.infer<typeof memoryConfidenceSchema>;
export type ConflictType = z.infer<typeof conflictTypeSchema>;
export type ConflictSeverity = z.infer<typeof conflictSeveritySchema>;
