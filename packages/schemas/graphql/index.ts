import { z } from "zod";

import {
  type MemoryConfidence,
  type MemoryStatus,
  type MemoryType,
  type MemoryVisibility,
  memoryStatusSchema,
  memoryTypeSchema,
  memoryVisibilitySchema,
  nonEmptyStringSchema,
} from "../src/index.js";

export type { MemoryConfidence, MemoryStatus, MemoryType, MemoryVisibility } from "../src/index.js";

export {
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

export type SearchMemoriesInput = z.infer<typeof searchMemoriesInputSchema>;
export type CreateMemoryCandidateInput = z.infer<typeof createMemoryCandidateInputSchema>;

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

	type Memory {
		body: String!
		confidence: MemoryConfidence
		createdAt: String!
		createdBy: String!
		expiresAt: String
		id: ID!
		projectId: ID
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

	type Query {
		memory(id: ID!): Memory
		searchMemories(input: SearchMemoriesInput!): [Memory!]!
	}

	type Mutation {
		approveMemory(id: ID!): Memory!
		createMemoryCandidate(input: CreateMemoryCandidateInput!): Memory!
		deprecateMemory(id: ID!): Memory!
		rejectMemory(id: ID!): Memory!
	}
`;
