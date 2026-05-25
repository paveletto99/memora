import { z } from "zod";
import { createMemoryCandidateInputSchema as graphqlCreateMemoryCandidateInputSchema } from "../graphql/index.js";
import {
  conflictSeveritySchema,
  conflictTypeSchema,
  memoryConfidenceSchema,
  memoryStatusSchema,
  memoryTypeSchema,
  memoryVisibilitySchema,
  nonEmptyStringSchema,
} from "../src/index.js";

export const MAX_CONTEXT_ITEMS = 12;
export const createMemoryCandidateInputSchema = graphqlCreateMemoryCandidateInputSchema;

const retrievedMemoryStatusSchema = z.enum(["approved", "deprecated"] as const);

export const persistedMemorySchema = z.object({
  body: nonEmptyStringSchema,
  confidence: memoryConfidenceSchema.optional(),
  createdAt: nonEmptyStringSchema,
  createdBy: nonEmptyStringSchema,
  expiresAt: nonEmptyStringSchema.optional(),
  id: nonEmptyStringSchema,
  projectId: nonEmptyStringSchema.optional(),
  sourceArtifactId: nonEmptyStringSchema.optional(),
  sourceSpan: nonEmptyStringSchema.optional(),
  status: memoryStatusSchema,
  summary: nonEmptyStringSchema,
  supersedesMemoryId: nonEmptyStringSchema.optional(),
  teamId: nonEmptyStringSchema,
  title: nonEmptyStringSchema,
  type: memoryTypeSchema,
  updatedAt: nonEmptyStringSchema,
  visibility: memoryVisibilitySchema,
});

export const persistedMemoryChunkSchema = z.object({
  chunkIndex: z.number().int().min(0),
  chunkText: nonEmptyStringSchema,
  createdAt: nonEmptyStringSchema,
  id: nonEmptyStringSchema,
  memoryId: nonEmptyStringSchema,
  memoryStatus: memoryStatusSchema,
  memoryType: memoryTypeSchema,
  projectId: nonEmptyStringSchema.optional(),
  teamId: nonEmptyStringSchema,
  tokenCount: z.number().int().min(0).optional(),
  updatedAt: nonEmptyStringSchema,
});

export const memoryConflictSchema = z.object({
  conflictType: conflictTypeSchema,
  explanation: nonEmptyStringSchema,
  id: nonEmptyStringSchema,
  memoryAId: nonEmptyStringSchema,
  memoryBId: nonEmptyStringSchema,
  severity: conflictSeveritySchema,
});

export const retrievedMemorySchema = z.object({
  confidence: memoryConfidenceSchema,
  chunkId: nonEmptyStringSchema,
  id: nonEmptyStringSchema,
  memoryId: nonEmptyStringSchema,
  relevantExcerpt: nonEmptyStringSchema,
  retrievalSignals: z.object({
    denseRank: z.number().int().min(1).optional(),
    denseScore: z.number().optional(),
    lexicalRank: z.number().int().min(1).optional(),
    lexicalScore: z.number().optional(),
    rerankScore: z.number().optional(),
    rrfScore: z.number(),
  }),
  source: z.object({
    artifactId: nonEmptyStringSchema.optional(),
    sourceSpan: nonEmptyStringSchema.optional(),
  }),
  status: retrievedMemoryStatusSchema,
  summary: nonEmptyStringSchema,
  title: nonEmptyStringSchema,
  type: memoryTypeSchema,
  updatedAt: nonEmptyStringSchema,
});

export const contextPacketSchema = z.object({
  conflicts: z.array(memoryConflictSchema),
  memories: z.array(retrievedMemorySchema),
  omitted: z.object({
    duplicate: z.number().int().min(0),
    lowScore: z.number().int().min(0),
    stale: z.number().int().min(0),
    unauthorized: z.number().int().min(0),
  }),
  promptHints: z.array(nonEmptyStringSchema),
  query: nonEmptyStringSchema,
  scope: z.object({
    projectIds: z.array(nonEmptyStringSchema).optional(),
    teamId: nonEmptyStringSchema,
  }),
});

export const retrieveMemoryInputSchema = z.object({
  freshness: z
    .object({
      includeDeprecated: z.boolean().optional(),
      updatedAfter: nonEmptyStringSchema.optional(),
    })
    .optional(),
  maxItems: z.number().int().min(1).max(MAX_CONTEXT_ITEMS).optional(),
  memoryTypes: z.array(memoryTypeSchema).min(1).optional(),
  projectIds: z.array(nonEmptyStringSchema).min(1).optional(),
  query: nonEmptyStringSchema,
  teamId: nonEmptyStringSchema,
});

export const getMemoryInputSchema = z.object({
  memoryId: nonEmptyStringSchema,
});

export const getMemoryOutputSchema = z.object({
  chunks: z.array(persistedMemoryChunkSchema),
  memory: persistedMemorySchema,
});

export const createMemoryCandidateOutputSchema = z.object({
  memoryId: nonEmptyStringSchema,
  status: z.literal("draft"),
});

export const getSkillPromptInputSchema = z
  .object({
    skillId: nonEmptyStringSchema.optional(),
    skillName: nonEmptyStringSchema.optional(),
    taskContext: nonEmptyStringSchema.optional(),
  })
  .refine((value: { skillId?: string; skillName?: string }) => value.skillId || value.skillName, {
    message: "Provide either skillId or skillName.",
    path: ["skillId"],
  });

export const getSkillPromptOutputSchema = z.object({
  prompt: nonEmptyStringSchema,
  skillId: nonEmptyStringSchema,
  sourceMemoryIds: z.array(nonEmptyStringSchema),
  title: nonEmptyStringSchema,
});

export const suggestSkillFromMemoriesInputSchema = z.object({
  objective: nonEmptyStringSchema,
  projectId: nonEmptyStringSchema,
});

export const suggestSkillFromMemoriesOutputSchema = z.object({
  memoryId: nonEmptyStringSchema,
  sourceMemoryIds: z.array(nonEmptyStringSchema),
  status: z.literal("draft"),
});

export const listMemoryConflictsInputSchema = z.object({
  projectId: nonEmptyStringSchema,
});

export const listMemoryConflictsOutputSchema = z.object({
  conflicts: z.array(memoryConflictSchema),
});

export const projectMemoriesResourceOutputSchema = z.object({
  memories: z.array(persistedMemorySchema),
  projectId: nonEmptyStringSchema,
  teamId: nonEmptyStringSchema,
});

export const reviewMemoryConflictPromptInputSchema = z.object({
  explanation: nonEmptyStringSchema.optional(),
  memoryAId: nonEmptyStringSchema,
  memoryBId: nonEmptyStringSchema,
});

export type PersistedMemory = z.infer<typeof persistedMemorySchema>;
export type PersistedMemoryChunk = z.infer<typeof persistedMemoryChunkSchema>;
export type MemoryConflict = z.infer<typeof memoryConflictSchema>;
export type RetrievedMemory = z.infer<typeof retrievedMemorySchema>;
export type ContextPacket = z.infer<typeof contextPacketSchema>;
export type RetrieveMemoryInput = z.infer<typeof retrieveMemoryInputSchema>;
export type RetrieveMemoryToolInput = z.input<typeof retrieveMemoryInputSchema>;
export type GetMemoryToolInput = z.input<typeof getMemoryInputSchema>;
export type GetMemoryToolOutput = z.infer<typeof getMemoryOutputSchema>;
export type CreateMemoryCandidateToolInput = z.input<typeof createMemoryCandidateInputSchema>;
export type CreateMemoryCandidateToolOutput = z.infer<typeof createMemoryCandidateOutputSchema>;
export type GetSkillPromptInput = z.infer<typeof getSkillPromptInputSchema>;
export type GetSkillPromptToolInput = z.input<typeof getSkillPromptInputSchema>;
export type GetSkillPromptToolOutput = z.infer<typeof getSkillPromptOutputSchema>;
export type SuggestSkillFromMemoriesToolInput = z.input<typeof suggestSkillFromMemoriesInputSchema>;
export type SuggestSkillFromMemoriesToolOutput = z.infer<typeof suggestSkillFromMemoriesOutputSchema>;
export type ListMemoryConflictsToolInput = z.input<typeof listMemoryConflictsInputSchema>;
export type ListMemoryConflictsToolOutput = z.infer<typeof listMemoryConflictsOutputSchema>;
export type ProjectMemoriesResourceOutput = z.infer<typeof projectMemoriesResourceOutputSchema>;
export type ReviewMemoryConflictPromptInput = z.infer<typeof reviewMemoryConflictPromptInputSchema>;
