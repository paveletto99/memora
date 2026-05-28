import { z } from "zod";

import {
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

export type SearchMemoriesInput = z.infer<typeof searchMemoriesInputSchema>;
export type CreateMemoryCandidateInput = z.infer<typeof createMemoryCandidateInputSchema>;
export type CreateMemoryArtifactInput = z.infer<typeof createMemoryArtifactInputSchema>;
export type ListMemoryArtifactsInput = z.infer<typeof listMemoryArtifactsInputSchema>;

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

	type Query {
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
		rejectMemory(id: ID!, reviewNotes: String): Memory!
	}
`;
