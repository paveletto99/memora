import { describe, expect, it } from "vitest";

import { jobRunSchema, memoryArtifactSchema, retrievalTraceSchema, skillSchema } from "./index.js";

const TIMESTAMP = "2026-05-28T10:00:00.000Z";

describe("shared contract schemas", () => {
  it("validates artifact, skill, retrieval trace, and job run contracts", () => {
    expect(
      memoryArtifactSchema.parse({
        contentHash: "sha256:artifact-1",
        createdAt: TIMESTAMP,
        createdBy: "user-1",
        id: "artifact-1",
        projectId: "project-1",
        rawTextPath: "artifacts/team-1/project-1/artifact-1.md",
        sourceType: "llm_thread",
        suggestedVisibility: "team",
        teamId: "team-1",
        title: "Retrieval design thread",
        updatedAt: TIMESTAMP,
      }),
    ).toMatchObject({ id: "artifact-1", sourceType: "llm_thread" });

    expect(
      skillSchema.parse({
        createdAt: TIMESTAMP,
        createdBy: "user-1",
        description: "Use approved memory for retrieval debugging.",
        id: "skill-1",
        isLatestApproved: false,
        name: "retrieval-debugging",
        ownerTeamId: "team-1",
        parentSkillId: "skill-root-1",
        promptTemplate: "Retrieve approved memory before debugging retrieval misses.",
        requiredTools: ["retrieve_memory"],
        reviewNotes: "Needs reviewer approval before publication.",
        sourceMemoryIds: ["memory-1"],
        status: "draft",
        supersedesSkillId: "skill-previous",
        updatedAt: TIMESTAMP,
        version: "0.1.0",
      }),
    ).toMatchObject({ id: "skill-1", status: "draft" });

    expect(
      retrievalTraceSchema.parse({
        callerUserId: "agent-1",
        createdAt: TIMESTAMP,
        denseResultIds: [],
        finalMemoryIds: ["memory-1"],
        fusedResultIds: ["chunk-1"],
        id: "trace-1",
        lexicalResultIds: ["chunk-1"],
        metadata: {
          denseResultCount: 0,
          denseWeight: 1.4,
          exactnessScore: 0.2,
          finalMemoryCount: 1,
          fusedResultCount: 1,
          intent: "conceptual_lookup",
          lexicalResultCount: 1,
          lexicalWeight: 0.9,
          semanticScore: 0.8,
        },
        omitted: {
          duplicate: 0,
          lowScore: 0,
          stale: 0,
          unauthorized: 0,
        },
        projectIds: ["project-1"],
        query: "How do we debug retrieval?",
        teamId: "team-1",
      }),
    ).toMatchObject({ id: "trace-1", finalMemoryIds: ["memory-1"] });

    expect(
      jobRunSchema.parse({
        attempts: 0,
        id: "job-1",
        maxAttempts: 3,
        queuedAt: TIMESTAMP,
        sourceArtifactId: "artifact-1",
        status: "queued",
        teamId: "team-1",
        type: "memory_candidate_extraction",
      }),
    ).toMatchObject({ id: "job-1", status: "queued" });
  });
});
