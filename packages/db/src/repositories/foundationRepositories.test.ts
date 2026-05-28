import { describe, expect, it } from "vitest";

import { loadMigrations } from "../migrations.js";
import { openSQLiteConnection, type SQLiteConnection } from "../sqlite.js";
import { createAuditEventRepository } from "./auditEventRepository.js";
import { createJobRunRepository } from "./jobRunRepository.js";
import { createMemoryArtifactRepository } from "./memoryArtifactRepository.js";
import { createMemoryConflictRepository } from "./memoryConflictRepository.js";
import { createMemoryRepository } from "./memoryRepository.js";
import { createRetrievalTraceRepository } from "./retrievalTraceRepository.js";
import { createSkillRepository } from "./skillRepository.js";

const TIMESTAMP = "2026-05-28T10:00:00.000Z";

describe("foundation repositories", () => {
  it("persists skills, audit events, retrieval traces, conflicts, job runs, and review metadata", async () => {
    const connection = await openMigratedMemoryDatabase();

    try {
      const repositories = {
        auditEvents: createAuditEventRepository(connection),
        jobRuns: createJobRunRepository(connection),
        memoryArtifacts: createMemoryArtifactRepository(connection),
        memoryConflicts: createMemoryConflictRepository(connection),
        memories: createMemoryRepository(connection),
        retrievalTraces: createRetrievalTraceRepository(connection),
        skills: createSkillRepository(connection),
      };

      repositories.memoryArtifacts.createMemoryArtifact({
        createdAt: TIMESTAMP,
        createdBy: "user-1",
        id: "artifact-1",
        projectId: "project-1",
        rawTextPath: "artifacts/team-1/project-1/artifact-1.md",
        sourceType: "llm_thread",
        suggestedVisibility: "team",
        teamId: "team-1",
        title: "Retrieval thread",
        updatedAt: TIMESTAMP,
      });
      repositories.memories.createMemoryCandidate({
        body: "Draft memory body.",
        createdAt: TIMESTAMP,
        createdBy: "user-1",
        id: "memory-1",
        projectId: "project-1",
        sourceArtifactId: "artifact-1",
        summary: "Draft memory summary.",
        teamId: "team-1",
        title: "Draft memory",
        type: "decision",
        updatedAt: TIMESTAMP,
        visibility: "team",
      });
      repositories.memories.createMemory({
        body: "Older approved memory body.",
        createdAt: TIMESTAMP,
        createdBy: "user-1",
        id: "memory-2",
        projectId: "project-1",
        status: "approved",
        summary: "Older approved memory summary.",
        teamId: "team-1",
        title: "Older memory",
        type: "decision",
        updatedAt: TIMESTAMP,
        visibility: "team",
      });

      const reviewedMemory = repositories.memories.updateMemoryStatus({
        id: "memory-1",
        reviewedAt: TIMESTAMP,
        reviewedBy: "reviewer-1",
        reviewNotes: "Approved after checking artifact provenance.",
        status: "approved",
        updatedAt: TIMESTAMP,
      });
      expect(reviewedMemory).toMatchObject({
        id: "memory-1",
        reviewedAt: TIMESTAMP,
        reviewedBy: "reviewer-1",
        reviewNotes: "Approved after checking artifact provenance.",
        status: "approved",
      });

      repositories.skills.createSkill({
        createdAt: TIMESTAMP,
        createdBy: "user-1",
        description: "Use approved retrieval memories.",
        id: "skill-1",
        name: "retrieval-debugging",
        ownerTeamId: "team-1",
        projectId: "project-1",
        promptTemplate: "Retrieve memory before debugging retrieval misses.",
        requiredTools: ["retrieve_memory"],
        sourceMemoryIds: ["memory-1"],
        status: "draft",
        updatedAt: TIMESTAMP,
        version: "0.1.0",
      });
      expect(repositories.skills.listSkills({ ownerTeamId: "team-1", projectId: "project-1" })).toHaveLength(1);

      repositories.auditEvents.createAuditEvent({
        action: "memory_candidate_approved",
        actorUserId: "reviewer-1",
        createdAt: TIMESTAMP,
        id: "audit-1",
        metadata: { reviewedMemoryId: "memory-1" },
        projectId: "project-1",
        targetId: "memory-1",
        targetType: "memory",
        teamId: "team-1",
      });
      expect(repositories.auditEvents.listAuditEvents({ teamId: "team-1" })).toHaveLength(1);

      repositories.retrievalTraces.createRetrievalTrace({
        callerUserId: "agent-1",
        createdAt: TIMESTAMP,
        denseResultIds: [],
        finalMemoryIds: ["memory-1"],
        fusedResultIds: ["chunk-1"],
        id: "trace-1",
        lexicalResultIds: ["chunk-1"],
        omitted: {
          duplicate: 0,
          lowScore: 0,
          stale: 0,
          unauthorized: 0,
        },
        projectIds: ["project-1"],
        query: "How do we debug retrieval?",
        teamId: "team-1",
      });
      expect(repositories.retrievalTraces.getRetrievalTraceById("trace-1")).toMatchObject({
        finalMemoryIds: ["memory-1"],
        id: "trace-1",
      });

      repositories.memoryConflicts.createMemoryConflict({
        conflictType: "superseded_memory",
        detectedAt: TIMESTAMP,
        explanation: "memory-1 supersedes memory-2.",
        id: "conflict-1",
        memoryAId: "memory-1",
        memoryBId: "memory-2",
        projectId: "project-1",
        severity: "medium",
        status: "open",
        teamId: "team-1",
      });
      expect(repositories.memoryConflicts.listMemoryConflicts({ status: "open", teamId: "team-1" })).toHaveLength(1);

      repositories.jobRuns.createJobRun({
        attempts: 0,
        createdBy: "user-1",
        id: "job-1",
        maxAttempts: 3,
        metadata: {
          payloadId: "artifact-payload-1",
        },
        projectId: "project-1",
        queuedAt: TIMESTAMP,
        sourceArtifactId: "artifact-1",
        status: "queued",
        teamId: "team-1",
        type: "memory_candidate_extraction",
      });
      expect(repositories.jobRuns.updateJobRunStatus({ attempts: 1, id: "job-1", status: "running" })).toMatchObject({
        attempts: 1,
        id: "job-1",
        metadata: {
          payloadId: "artifact-payload-1",
        },
        status: "running",
      });
      expect(
        repositories.jobRuns.updateJobRunStatus({
          id: "job-1",
          metadata: {
            outputId: "memory-1",
          },
          status: "succeeded",
        }),
      ).toMatchObject({
        id: "job-1",
        metadata: {
          outputId: "memory-1",
        },
        status: "succeeded",
      });
    } finally {
      connection.close();
    }
  });
});

async function openMigratedMemoryDatabase(): Promise<SQLiteConnection> {
  const connection = await openSQLiteConnection({ databasePath: ":memory:" });
  const migrations = await loadMigrations();

  for (const migration of migrations.filter((migration) => !migration.optional)) {
    connection.exec(migration.sql);
  }

  return connection;
}
