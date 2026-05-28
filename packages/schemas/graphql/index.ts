import { z } from "zod";

import {
  type JobRunStatus,
  type JobRunType,
  jobRunStatusSchema,
  jobRunTypeSchema,
  type MemoryArtifactSourceType,
  type MemoryConfidence,
  type MemoryStatus,
  type MemoryType,
  type MemoryVisibility,
  memoryArtifactSourceTypeSchema,
  memoryStatusSchema,
  memoryTypeSchema,
  memoryVisibilitySchema,
  nonEmptyStringSchema,
} from "../src/index.js";

export type {
  MemoryArtifactSourceType,
  MemoryConfidence,
  MemoryStatus,
  MemoryType,
  MemoryVisibility,
} from "../src/index.js";

export {
  jobRunStatusSchema,
  jobRunTypeSchema,
  memoryArtifactSourceTypeSchema,
  memoryConfidenceSchema,
  memoryIdentifierSchema,
  memoryStatusSchema,
  memoryTypeSchema,
  memoryVisibilitySchema,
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

export const createMemoryArtifactInputSchema = z.object({
  contentHash: nonEmptyStringSchema.optional(),
  projectId: nonEmptyStringSchema.optional(),
  rawTextPath: nonEmptyStringSchema,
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

export type GraphqlCallerIdentity = {
  projectIds: readonly string[];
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

export type SearchMemoriesInput = z.infer<typeof searchMemoriesInputSchema>;
export type CreateMemoryCandidateInput = z.infer<typeof createMemoryCandidateInputSchema>;
export type CreateMemoryArtifactInput = z.infer<typeof createMemoryArtifactInputSchema>;
export type ListMemoryArtifactsInput = z.infer<typeof listMemoryArtifactsInputSchema>;
export type ListJobRunsInput = z.infer<typeof listJobRunsInputSchema>;
export type EnqueueMemoryCandidateExtractionJobInput = z.infer<typeof enqueueMemoryCandidateExtractionJobInputSchema>;
export type EnqueueMemoryIndexingJobsInput = z.infer<typeof enqueueMemoryIndexingJobsInputSchema>;

export const memoraGraphqlTypeDefs = /* GraphQL */ `
	enum MemoryType {
		decision
		procedure
		project_fact
		coding_convention
		failure_lesson
		prompt_pattern
		skill_candidate
		open_question
	}

	enum MemoryVisibility {
		private
		team
		org
	}

	enum MemoryStatus {
		draft
		approved
		deprecated
		rejected
	}

	enum MemoryConfidence {
		low
		medium
		high
	}

	enum MemoryArtifactSourceType {
		llm_thread
		markdown
		document
		manual_note
	}

	enum JobRunType {
		artifact_ingestion
		memory_candidate_extraction
		memory_chunking
		embedding_generation
		lexical_indexing
		vector_indexing
		conflict_detection
		retrieval_evaluation
		skill_candidate_generation
	}

	enum JobRunStatus {
		queued
		running
		succeeded
		failed
		canceled
	}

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

	type Query {
		jobRun(id: ID!): JobRun
		jobRuns(input: ListJobRunsInput!): [JobRun!]!
		memory(id: ID!): Memory
		memoryArtifact(id: ID!): MemoryArtifact
		memoryArtifacts(input: ListMemoryArtifactsInput!): [MemoryArtifact!]!
		searchMemories(input: SearchMemoriesInput!): [Memory!]!
	}

	type Mutation {
		approveMemory(id: ID!, reviewNotes: String): Memory!
		createMemoryArtifact(input: CreateMemoryArtifactInput!): MemoryArtifact!
		createMemoryCandidate(input: CreateMemoryCandidateInput!): Memory!
		deprecateMemory(id: ID!): Memory!
		enqueueMemoryCandidateExtractionJob(input: EnqueueMemoryCandidateExtractionJobInput!): JobRun!
		enqueueMemoryIndexingJobs(input: EnqueueMemoryIndexingJobsInput!): [JobRun!]!
		rejectMemory(id: ID!, reviewNotes: String): Memory!
	}
`;
