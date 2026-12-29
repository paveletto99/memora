import {
  AUDIT_ACTIONS,
  AUDIT_TARGET_TYPES,
  JOB_RUN_STATUSES,
  JOB_RUN_TYPES,
  MEMORY_ARTIFACT_SOURCE_TYPES,
  MEMORY_CONFIDENCES,
  MEMORY_CONFLICT_SEVERITIES,
  MEMORY_CONFLICT_STATUSES,
  MEMORY_CONFLICT_TYPES,
  MEMORY_STATUSES,
  MEMORY_TYPES,
  MEMORY_VISIBILITIES,
  SKILL_STATUSES,
} from "@memora/core/domain";
import { z } from "zod";
import {
  auditActionSchema,
  auditTargetTypeSchema,
  conflictSeveritySchema,
  conflictStatusSchema,
  conflictTypeSchema,
  jobRunStatusSchema,
  jobRunTypeSchema,
  memoryArtifactSourceTypeSchema,
  memoryConfidenceSchema,
  memoryStatusSchema,
  memoryTypeSchema,
  memoryVisibilitySchema,
  nonEmptyStringSchema,
  skillStatusSchema,
} from "../src/index.js";
import type {
  AuditAction,
  AuditTargetType,
  ConflictSeverity,
  ConflictStatus,
  ConflictType,
  JobRunStatus,
  JobRunType,
  MemoryArtifactSourceType,
  MemoryConfidence,
  MemoryStatus,
  MemoryType,
  MemoryVisibility,
  SkillStatus,
} from "../src/index.js";

export type {
  AuditAction,
  AuditTargetType,
  ConflictSeverity,
  ConflictStatus,
  ConflictType,
  MemoryArtifactSourceType,
  MemoryConfidence,
  MemoryStatus,
  MemoryType,
  MemoryVisibility,
  SkillStatus,
} from "../src/index.js";

export {
  auditActionSchema,
  auditTargetTypeSchema,
  conflictSeveritySchema,
  conflictStatusSchema,
  conflictTypeSchema,
  jobRunStatusSchema,
  jobRunTypeSchema,
  memoryArtifactSourceTypeSchema,
  memoryConfidenceSchema,
  memoryIdentifierSchema,
  memoryStatusSchema,
  memoryTypeSchema,
  memoryVisibilitySchema,
  skillStatusSchema,
} from "../src/index.js";

export const searchMemoriesInputSchema = z.object({
  limit: z.number().int().min(1).max(100).optional(),
  projectId: nonEmptyStringSchema.optional(),
  query: nonEmptyStringSchema.optional(),
  status: memoryStatusSchema.optional(),
  teamId: nonEmptyStringSchema,
  type: memoryTypeSchema.optional(),
  updatedAfter: nonEmptyStringSchema.optional(),
  visibility: memoryVisibilitySchema.optional(),
});

export const createMemoryCandidateInputSchema = z.object({
  body: nonEmptyStringSchema.optional(),
  projectId: nonEmptyStringSchema.optional(),
  proposedType: memoryTypeSchema.optional(),
  sourceArtifactId: nonEmptyStringSchema,
  summary: nonEmptyStringSchema.optional(),
  teamId: nonEmptyStringSchema,
  title: nonEmptyStringSchema.optional(),
  visibility: memoryVisibilitySchema,
});

export const updateMemoryCandidateInputSchema = z.object({
  body: nonEmptyStringSchema,
  confidence: memoryConfidenceSchema.optional(),
  id: nonEmptyStringSchema,
  reviewNotes: nonEmptyStringSchema.optional(),
  summary: nonEmptyStringSchema,
  title: nonEmptyStringSchema,
  type: memoryTypeSchema,
  visibility: memoryVisibilitySchema,
});

// The worker reads and writes artifact text under its artifact root and refuses paths that resolve
// outside it. The API cannot see that root, so it rejects what could escape it: absolute paths, drive
// letters, and `..` segments.
const artifactRawTextPathSchema = nonEmptyStringSchema.refine(
  (rawTextPath) => !/^([/\\]|[A-Za-z]:)/.test(rawTextPath) && !rawTextPath.split(/[/\\]/).includes(".."),
  { message: "Must be a relative path inside the artifact root" },
);

export const createMemoryArtifactInputSchema = z.object({
  contentHash: nonEmptyStringSchema.optional(),
  projectId: nonEmptyStringSchema.optional(),
  rawTextPath: artifactRawTextPathSchema,
  sourceType: memoryArtifactSourceTypeSchema,
  suggestedVisibility: memoryVisibilitySchema,
  teamId: nonEmptyStringSchema,
  title: nonEmptyStringSchema,
});

export const listMemoryArtifactsInputSchema = z.object({
  createdAfter: nonEmptyStringSchema.optional(),
  createdBy: nonEmptyStringSchema.optional(),
  limit: z.number().int().min(1).max(100).optional(),
  projectId: nonEmptyStringSchema.optional(),
  sourceType: memoryArtifactSourceTypeSchema.optional(),
  suggestedVisibility: memoryVisibilitySchema.optional(),
  teamId: nonEmptyStringSchema,
});

export const listJobRunsInputSchema = z.object({
  limit: z.number().int().min(1).max(100).optional(),
  memoryId: nonEmptyStringSchema.optional(),
  projectId: nonEmptyStringSchema.optional(),
  sourceArtifactId: nonEmptyStringSchema.optional(),
  status: jobRunStatusSchema.optional(),
  teamId: nonEmptyStringSchema,
  type: jobRunTypeSchema.optional(),
});

export const enqueueMemoryCandidateExtractionJobInputSchema = z.object({
  maxAttempts: z.number().int().min(1).max(10).optional(),
  sourceArtifactId: nonEmptyStringSchema,
  teamId: nonEmptyStringSchema,
});

export const enqueueMemoryIndexingJobsInputSchema = z.object({
  includeVectorIndexing: z.boolean().optional(),
  maxAttempts: z.number().int().min(1).max(10).optional(),
  memoryId: nonEmptyStringSchema,
  teamId: nonEmptyStringSchema,
});

export const listMemoryConflictsInputSchema = z.object({
  conflictType: conflictTypeSchema.optional(),
  limit: z.number().int().min(1).max(100).optional(),
  memoryId: nonEmptyStringSchema.optional(),
  projectId: nonEmptyStringSchema.optional(),
  severity: conflictSeveritySchema.optional(),
  status: conflictStatusSchema.optional(),
  teamId: nonEmptyStringSchema,
});

export const updateMemoryConflictStatusInputSchema = z.object({
  id: nonEmptyStringSchema,
  resolutionNotes: nonEmptyStringSchema.optional(),
});

export const listSkillsInputSchema = z.object({
  isLatestApproved: z.boolean().optional(),
  limit: z.number().int().min(1).max(100).optional(),
  name: nonEmptyStringSchema.optional(),
  ownerTeamId: nonEmptyStringSchema,
  parentSkillId: nonEmptyStringSchema.optional(),
  projectId: nonEmptyStringSchema.optional(),
  status: skillStatusSchema.optional(),
});

export const createSkillVersionInputSchema = z.object({
  baseSkillId: nonEmptyStringSchema,
  description: nonEmptyStringSchema.optional(),
  promptTemplate: nonEmptyStringSchema.optional(),
  requiredTools: z.array(nonEmptyStringSchema).min(1).optional(),
  sourceMemoryIds: z.array(nonEmptyStringSchema).min(1).optional(),
  version: nonEmptyStringSchema.optional(),
});

export const listRetrievalTracesInputSchema = z.object({
  callerUserId: nonEmptyStringSchema.optional(),
  createdAfter: nonEmptyStringSchema.optional(),
  limit: z.number().int().min(1).max(100).optional(),
  projectId: nonEmptyStringSchema.optional(),
  teamId: nonEmptyStringSchema,
});

export const listAuditEventsInputSchema = z.object({
  action: auditActionSchema.optional(),
  actorUserId: nonEmptyStringSchema.optional(),
  createdAfter: nonEmptyStringSchema.optional(),
  limit: z.number().int().min(1).max(100).optional(),
  projectId: nonEmptyStringSchema.optional(),
  targetId: nonEmptyStringSchema.optional(),
  targetType: auditTargetTypeSchema.optional(),
  teamId: nonEmptyStringSchema,
});

export type GraphqlCallerIdentity = {
  projectIds: ReadonlyArray<string>;
  teamId?: string;
  userId: string;
};

export type GraphqlMemory = {
  body: string;
  confidence?: MemoryConfidence;
  createdAt: string;
  createdBy: string;
  expiresAt?: string;
  id: string;
  projectId?: string;
  reviewedAt?: string;
  reviewedBy?: string;
  reviewNotes?: string;
  sourceArtifactId?: string;
  sourceSpan?: string;
  status: MemoryStatus;
  summary: string;
  supersedesMemoryId?: string;
  teamId: string;
  title: string;
  type: MemoryType;
  updatedAt: string;
  visibility: MemoryVisibility;
};

export type GraphqlMemoryArtifact = {
  contentHash?: string;
  createdAt: string;
  createdBy: string;
  id: string;
  projectId?: string;
  rawTextPath: string;
  sourceType: MemoryArtifactSourceType;
  suggestedVisibility: MemoryVisibility;
  teamId: string;
  title: string;
  updatedAt: string;
};

export type GraphqlJobRun = {
  attempts: number;
  createdBy?: string;
  errorMessage?: string;
  finishedAt?: string;
  id: string;
  maxAttempts: number;
  memoryId?: string;
  projectId?: string;
  queuedAt: string;
  skillId?: string;
  sourceArtifactId?: string;
  startedAt?: string;
  status: JobRunStatus;
  teamId: string;
  type: JobRunType;
};

export type GraphqlMemoryConflict = {
  conflictType: ConflictType;
  detectedAt: string;
  explanation: string;
  id: string;
  memoryAId: string;
  memoryBId: string;
  projectId?: string;
  resolvedAt?: string;
  resolvedBy?: string;
  resolutionNotes?: string;
  severity: ConflictSeverity;
  status: ConflictStatus;
  teamId: string;
};

export type GraphqlSkill = {
  approvedAt?: string;
  approvedBy?: string;
  createdAt: string;
  createdBy: string;
  deprecatedAt?: string;
  description: string;
  id: string;
  isLatestApproved: boolean;
  name: string;
  ownerTeamId: string;
  parentSkillId: string;
  projectId?: string;
  promptTemplate: string;
  requiredTools: Array<string>;
  reviewNotes?: string;
  sourceMemoryIds: Array<string>;
  status: SkillStatus;
  supersedesSkillId?: string;
  updatedAt: string;
  version: string;
};

export type GraphqlRetrievalTrace = {
  callerUserId: string;
  createdAt: string;
  denseResultIds: Array<string>;
  finalMemoryIds: Array<string>;
  finalMemories: Array<GraphqlRetrievalTraceMemory>;
  fusedResultIds: Array<string>;
  id: string;
  lexicalResultIds: Array<string>;
  metadata?: GraphqlRetrievalTraceMetadata;
  omitted: {
    duplicate: number;
    lowScore: number;
    stale: number;
    unauthorized: number;
  };
  projectIds?: Array<string>;
  query: string;
  teamId: string;
};

export type GraphqlRetrievalTraceMetadata = {
  denseResultCount: number;
  denseWeight?: number;
  exactnessScore?: number;
  finalMemoryCount: number;
  fusedResultCount: number;
  intent?: string;
  lexicalResultCount: number;
  lexicalWeight?: number;
  semanticScore?: number;
};

export type GraphqlRetrievalTraceMemory = {
  id: string;
  projectId?: string;
  status: MemoryStatus;
  summary: string;
  title: string;
  type: MemoryType;
  updatedAt: string;
  visibility: MemoryVisibility;
};

export type GraphqlAuditEvent = {
  action: AuditAction;
  actorUserId: string;
  createdAt: string;
  id: string;
  metadataJson?: string;
  projectId?: string;
  targetId: string;
  targetType: AuditTargetType;
  teamId: string;
};

export type SearchMemoriesInput = z.infer<typeof searchMemoriesInputSchema>;
export type CreateMemoryCandidateInput = z.infer<typeof createMemoryCandidateInputSchema>;
export type UpdateMemoryCandidateInput = z.infer<typeof updateMemoryCandidateInputSchema>;
export type CreateMemoryArtifactInput = z.infer<typeof createMemoryArtifactInputSchema>;
export type ListMemoryArtifactsInput = z.infer<typeof listMemoryArtifactsInputSchema>;
export type ListJobRunsInput = z.infer<typeof listJobRunsInputSchema>;
export type EnqueueMemoryCandidateExtractionJobInput = z.infer<typeof enqueueMemoryCandidateExtractionJobInputSchema>;
export type EnqueueMemoryIndexingJobsInput = z.infer<typeof enqueueMemoryIndexingJobsInputSchema>;
export type ListMemoryConflictsInput = z.infer<typeof listMemoryConflictsInputSchema>;
export type UpdateMemoryConflictStatusInput = z.infer<typeof updateMemoryConflictStatusInputSchema>;
export type ListSkillsInput = z.infer<typeof listSkillsInputSchema>;
export type CreateSkillVersionInput = z.infer<typeof createSkillVersionInputSchema>;
export type ListRetrievalTracesInput = z.infer<typeof listRetrievalTracesInputSchema>;
export type ListAuditEventsInput = z.infer<typeof listAuditEventsInputSchema>;

// Enums are generated from the @memora/core/domain vocabularies so the GraphQL contract cannot drift
// from the values the API validates and stores.
function graphqlEnum(name: string, values: ReadonlyArray<string>): string {
  return [`enum ${name} {`, ...values.map((value) => `    ${value}`), "  }"].join("\n");
}

export const memoraGraphqlTypeDefs = /* GraphQL */ `
  ${graphqlEnum("MemoryType", MEMORY_TYPES)}

  ${graphqlEnum("MemoryVisibility", MEMORY_VISIBILITIES)}

  ${graphqlEnum("MemoryStatus", MEMORY_STATUSES)}

  ${graphqlEnum("MemoryConfidence", MEMORY_CONFIDENCES)}

  ${graphqlEnum("MemoryArtifactSourceType", MEMORY_ARTIFACT_SOURCE_TYPES)}

  ${graphqlEnum("JobRunType", JOB_RUN_TYPES)}

  ${graphqlEnum("JobRunStatus", JOB_RUN_STATUSES)}

  ${graphqlEnum("SkillStatus", SKILL_STATUSES)}

  ${graphqlEnum("MemoryConflictType", MEMORY_CONFLICT_TYPES)}

  ${graphqlEnum("MemoryConflictSeverity", MEMORY_CONFLICT_SEVERITIES)}

  ${graphqlEnum("MemoryConflictStatus", MEMORY_CONFLICT_STATUSES)}

  ${graphqlEnum("AuditAction", AUDIT_ACTIONS)}

  ${graphqlEnum("AuditTargetType", AUDIT_TARGET_TYPES)}

  type MemoryArtifact {
    contentHash: String
    createdAt: String!
    createdBy: String!
    id: ID!
    projectId: ID
    rawTextPath: String!
    sourceType: MemoryArtifactSourceType!
    suggestedVisibility: MemoryVisibility!
    teamId: ID!
    title: String!
    updatedAt: String!
  }

  type Memory {
    body: String!
    confidence: MemoryConfidence
    createdAt: String!
    createdBy: String!
    expiresAt: String
    id: ID!
    projectId: ID
    reviewedAt: String
    reviewedBy: ID
    reviewNotes: String
    sourceArtifactId: ID
    sourceSpan: String
    status: MemoryStatus!
    summary: String!
    supersedesMemoryId: ID
    teamId: ID!
    title: String!
    type: MemoryType!
    updatedAt: String!
    visibility: MemoryVisibility!
  }

  type JobRun {
    attempts: Int!
    createdBy: ID
    errorMessage: String
    finishedAt: String
    id: ID!
    maxAttempts: Int!
    memoryId: ID
    projectId: ID
    queuedAt: String!
    skillId: ID
    sourceArtifactId: ID
    startedAt: String
    status: JobRunStatus!
    teamId: ID!
    type: JobRunType!
  }

  type MemoryConflict {
    conflictType: MemoryConflictType!
    detectedAt: String!
    explanation: String!
    id: ID!
    memoryAId: ID!
    memoryBId: ID!
    projectId: ID
    resolvedAt: String
    resolvedBy: ID
    resolutionNotes: String
    severity: MemoryConflictSeverity!
    status: MemoryConflictStatus!
    teamId: ID!
  }

  type Skill {
    approvedAt: String
    approvedBy: ID
    createdAt: String!
    createdBy: ID!
    deprecatedAt: String
    description: String!
    id: ID!
    isLatestApproved: Boolean!
    name: String!
    ownerTeamId: ID!
    parentSkillId: ID!
    projectId: ID
    promptTemplate: String!
    requiredTools: [String!]!
    reviewNotes: String
    sourceMemoryIds: [ID!]!
    status: SkillStatus!
    supersedesSkillId: ID
    updatedAt: String!
    version: String!
  }

  type RetrievalOmittedCounts {
    duplicate: Int!
    lowScore: Int!
    stale: Int!
    unauthorized: Int!
  }

  type RetrievalTrace {
    callerUserId: ID!
    createdAt: String!
    denseResultIds: [ID!]!
    finalMemoryIds: [ID!]!
    finalMemories: [RetrievalTraceMemory!]!
    fusedResultIds: [ID!]!
    id: ID!
    lexicalResultIds: [ID!]!
    metadata: RetrievalTraceMetadata
    omitted: RetrievalOmittedCounts!
    projectIds: [ID!]
    query: String!
    teamId: ID!
  }

  type RetrievalTraceMetadata {
    denseResultCount: Int!
    denseWeight: Float
    exactnessScore: Float
    finalMemoryCount: Int!
    fusedResultCount: Int!
    intent: String
    lexicalResultCount: Int!
    lexicalWeight: Float
    semanticScore: Float
  }

  type RetrievalTraceMemory {
    id: ID!
    projectId: ID
    status: MemoryStatus!
    summary: String!
    title: String!
    type: MemoryType!
    updatedAt: String!
    visibility: MemoryVisibility!
  }

  type AuditEvent {
    action: AuditAction!
    actorUserId: ID!
    createdAt: String!
    id: ID!
    metadataJson: String
    projectId: ID
    targetId: ID!
    targetType: AuditTargetType!
    teamId: ID!
  }

  input SearchMemoriesInput {
    limit: Int
    projectId: ID
    query: String
    status: MemoryStatus
    teamId: ID!
    type: MemoryType
    updatedAfter: String
    visibility: MemoryVisibility
  }

  input CreateMemoryCandidateInput {
    body: String
    projectId: ID
    proposedType: MemoryType
    sourceArtifactId: ID!
    summary: String
    teamId: ID!
    title: String
    visibility: MemoryVisibility!
  }

  input UpdateMemoryCandidateInput {
    body: String!
    confidence: MemoryConfidence
    id: ID!
    reviewNotes: String
    summary: String!
    title: String!
    type: MemoryType!
    visibility: MemoryVisibility!
  }

  input CreateMemoryArtifactInput {
    contentHash: String
    projectId: ID
    rawTextPath: String!
    sourceType: MemoryArtifactSourceType!
    suggestedVisibility: MemoryVisibility!
    teamId: ID!
    title: String!
  }

  input ListMemoryArtifactsInput {
    createdAfter: String
    createdBy: ID
    limit: Int
    projectId: ID
    sourceType: MemoryArtifactSourceType
    suggestedVisibility: MemoryVisibility
    teamId: ID!
  }

  input ListJobRunsInput {
    limit: Int
    memoryId: ID
    projectId: ID
    sourceArtifactId: ID
    status: JobRunStatus
    teamId: ID!
    type: JobRunType
  }

  input EnqueueMemoryCandidateExtractionJobInput {
    maxAttempts: Int
    sourceArtifactId: ID!
    teamId: ID!
  }

  input EnqueueMemoryIndexingJobsInput {
    includeVectorIndexing: Boolean
    maxAttempts: Int
    memoryId: ID!
    teamId: ID!
  }

  input ListMemoryConflictsInput {
    conflictType: MemoryConflictType
    limit: Int
    memoryId: ID
    projectId: ID
    severity: MemoryConflictSeverity
    status: MemoryConflictStatus
    teamId: ID!
  }

  input UpdateMemoryConflictStatusInput {
    id: ID!
    resolutionNotes: String
  }

  input ListSkillsInput {
    isLatestApproved: Boolean
    limit: Int
    name: String
    ownerTeamId: ID!
    parentSkillId: ID
    projectId: ID
    status: SkillStatus
  }

  input CreateSkillVersionInput {
    baseSkillId: ID!
    description: String
    promptTemplate: String
    requiredTools: [String!]
    sourceMemoryIds: [ID!]
    version: String
  }

  input ListRetrievalTracesInput {
    callerUserId: ID
    createdAfter: String
    limit: Int
    projectId: ID
    teamId: ID!
  }

  input ListAuditEventsInput {
    action: AuditAction
    actorUserId: ID
    createdAfter: String
    limit: Int
    projectId: ID
    targetId: ID
    targetType: AuditTargetType
    teamId: ID!
  }

  type Query {
    auditEvents(input: ListAuditEventsInput!): [AuditEvent!]!
    memoryConflict(id: ID!): MemoryConflict
    memoryConflicts(input: ListMemoryConflictsInput!): [MemoryConflict!]!
    jobRun(id: ID!): JobRun
    jobRuns(input: ListJobRunsInput!): [JobRun!]!
    memory(id: ID!): Memory
    memoryArtifact(id: ID!): MemoryArtifact
    memoryArtifacts(input: ListMemoryArtifactsInput!): [MemoryArtifact!]!
    retrievalTrace(id: ID!): RetrievalTrace
    retrievalTraces(input: ListRetrievalTracesInput!): [RetrievalTrace!]!
    searchMemories(input: SearchMemoriesInput!): [Memory!]!
    skill(id: ID!): Skill
    skills(input: ListSkillsInput!): [Skill!]!
  }

  type Mutation {
    approveMemory(id: ID!, reviewNotes: String): Memory!
    approveSkill(id: ID!, reviewNotes: String): Skill!
    createSkillVersion(input: CreateSkillVersionInput!): Skill!
    createMemoryArtifact(input: CreateMemoryArtifactInput!): MemoryArtifact!
    createMemoryCandidate(input: CreateMemoryCandidateInput!): Memory!
    deprecateMemory(id: ID!): Memory!
    deprecateSkill(id: ID!, reviewNotes: String): Skill!
    dismissMemoryConflict(input: UpdateMemoryConflictStatusInput!): MemoryConflict!
    enqueueMemoryCandidateExtractionJob(input: EnqueueMemoryCandidateExtractionJobInput!): JobRun!
    enqueueMemoryIndexingJobs(input: EnqueueMemoryIndexingJobsInput!): [JobRun!]!
    rejectMemory(id: ID!, reviewNotes: String): Memory!
    rejectSkill(id: ID!, reviewNotes: String): Skill!
    resolveMemoryConflict(input: UpdateMemoryConflictStatusInput!): MemoryConflict!
    updateMemoryCandidate(input: UpdateMemoryCandidateInput!): Memory!
  }
`;
