import { describe, expect, it } from "vitest";
import { loadMigrations } from "../migrations.js";
import { openSQLiteConnection } from "../sqlite.js";
import type { SQLiteConnection } from "../sqlite.js";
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
      });
      expect(repositories.retrievalTraces.getRetrievalTraceById("trace-1")).toMatchObject({
        finalMemoryIds: ["memory-1"],
        id: "trace-1",
        metadata: {
          denseResultCount: 0,
          denseWeight: 1.4,
          finalMemoryCount: 1,
          intent: "conceptual_lookup",
          lexicalResultCount: 1,
        },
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

  it("filters retrieval traces by exact project scope and keeps metadata optional", async () => {
    const connection = await openMigratedMemoryDatabase();

    try {
      const retrievalTraces = createRetrievalTraceRepository(connection);

      retrievalTraces.createRetrievalTrace({
        callerUserId: "agent-1",
        createdAt: TIMESTAMP,
        denseResultIds: [],
        finalMemoryIds: ["memory-project-1"],
        fusedResultIds: ["chunk-project-1"],
        id: "trace-project-1",
        lexicalResultIds: ["chunk-project-1"],
        omitted: {
          duplicate: 0,
          lowScore: 0,
          stale: 0,
          unauthorized: 0,
        },
        projectIds: ["project-1"],
        query: "project 1 retrieval",
        teamId: "team-1",
      });
      retrievalTraces.createRetrievalTrace({
        callerUserId: "agent-1",
        createdAt: TIMESTAMP,
        denseResultIds: [],
        finalMemoryIds: ["memory-project-10"],
        fusedResultIds: ["chunk-project-10"],
        id: "trace-project-10",
        lexicalResultIds: ["chunk-project-10"],
        metadata: {
          finalMemoryCount: 1,
          lexicalResultCount: 1,
        },
        omitted: {
          duplicate: 0,
          lowScore: 0,
          stale: 0,
          unauthorized: 0,
        },
        projectIds: ["project-10"],
        query: "project 10 retrieval",
        teamId: "team-1",
      });

      expect(retrievalTraces.listRetrievalTraces({ projectId: "project-1", teamId: "team-1" })).toEqual([
        expect.objectContaining({
          id: "trace-project-1",
          metadata: undefined,
          projectIds: ["project-1"],
        }),
      ]);
      expect(retrievalTraces.getRetrievalTraceById("trace-project-10")).toMatchObject({
        id: "trace-project-10",
        metadata: {
          finalMemoryCount: 1,
          lexicalResultCount: 1,
        },
      });
    } finally {
      connection.close();
    }
  });

  it("publishes skill versions atomically and marks the previous approved version deprecated", async () => {
    const connection = await openMigratedMemoryDatabase();

    try {
      const skills = createSkillRepository(connection);

      skills.createSkill({
        approvedAt: TIMESTAMP,
        approvedBy: "reviewer-1",
        createdAt: TIMESTAMP,
        createdBy: "user-1",
        description: "Original approved skill.",
        id: "skill-root",
        isLatestApproved: true,
        name: "retrieval-review",
        ownerTeamId: "team-1",
        projectId: "project-1",
        promptTemplate: "Review retrieval changes.",
        requiredTools: ["read_file"],
        sourceMemoryIds: ["memory-1"],
        status: "approved",
        updatedAt: TIMESTAMP,
        version: "0.1.0",
      });
      skills.createSkill({
        createdAt: TIMESTAMP,
        createdBy: "user-1",
        description: "Next draft skill.",
        id: "skill-next",
        name: "retrieval-review",
        ownerTeamId: "team-1",
        parentSkillId: "skill-root",
        projectId: "project-1",
        promptTemplate: "Review retrieval and trace changes.",
        requiredTools: ["read_file", "grep_search"],
        sourceMemoryIds: ["memory-1"],
        status: "draft",
        supersedesSkillId: "skill-root",
        updatedAt: TIMESTAMP,
        version: "0.1.1",
      });

      const result = skills.approveSkillVersion({
        approvedAt: TIMESTAMP,
        approvedBy: "reviewer-2",
        id: "skill-next",
        reviewNotes: "Published after validating source memories.",
        updatedAt: TIMESTAMP,
      });

      expect(result?.approvedSkill).toMatchObject({
        approvedBy: "reviewer-2",
        id: "skill-next",
        isLatestApproved: true,
        parentSkillId: "skill-root",
        reviewNotes: "Published after validating source memories.",
        status: "approved",
        supersedesSkillId: "skill-root",
        version: "0.1.1",
      });
      expect(result?.deprecatedSkill).toMatchObject({
        id: "skill-root",
        isLatestApproved: false,
        status: "deprecated",
      });
      expect(skills.listSkills({ isLatestApproved: true, ownerTeamId: "team-1" })).toEqual([
        expect.objectContaining({ id: "skill-next", version: "0.1.1" }),
      ]);
    } finally {
      connection.close();
    }
  });

  it("lists, for a set of projects, the skills without a project and the skills of those projects", async () => {
    const connection = await openMigratedMemoryDatabase();

    try {
      const skills = createSkillRepository(connection);
      const skill = (id: string, projectId?: string) =>
        skills.createSkill({
          createdAt: TIMESTAMP,
          createdBy: "user-1",
          description: `${id} description.`,
          id,
          name: id,
          ownerTeamId: "team-1",
          projectId,
          promptTemplate: `${id} prompt.`,
          requiredTools: [],
          sourceMemoryIds: [],
          status: "approved",
          updatedAt: TIMESTAMP,
          version: "1.0.0",
        });

      skill("skill-team-wide");
      skill("skill-project-1", "project-1");
      skill("skill-project-2", "project-2");
      skill("skill-project-3", "project-3");
      const listedIds = (projectIds: Array<string>) =>
        skills
          .listSkills({ ownerTeamId: "team-1", projectIds })
          .map((listed) => listed.id)
          .sort();

      expect(listedIds(["project-1", "project-2"])).toEqual(["skill-project-1", "skill-project-2", "skill-team-wide"]);
      expect(listedIds([])).toEqual(["skill-project-1", "skill-project-2", "skill-project-3", "skill-team-wide"]);
    } finally {
      connection.close();
    }
  });

  it("fails instead of returning a persisted vocabulary value the domain does not define", async () => {
    const connection = await openMigratedMemoryDatabase();

    try {
      const memories = createMemoryRepository(connection);
      const jobRuns = createJobRunRepository(connection);

      memories.createMemoryCandidate({
        body: "Draft memory body.",
        createdAt: TIMESTAMP,
        createdBy: "user-1",
        id: "memory-1",
        summary: "Draft memory summary.",
        teamId: "team-1",
        title: "Draft memory",
        type: "decision",
        updatedAt: TIMESTAMP,
        visibility: "team",
      });
      jobRuns.createJobRun({
        attempts: 0,
        id: "job-1",
        maxAttempts: 3,
        queuedAt: TIMESTAMP,
        status: "queued",
        teamId: "team-1",
        type: "memory_chunking",
      });
      connection.prepare("UPDATE memories SET status = ? WHERE id = ?;").run("archived", "memory-1");
      connection.prepare("UPDATE job_runs SET type = ? WHERE id = ?;").run("reindex_everything", "job-1");

      expect(() => memories.getMemoryById("memory-1")).toThrow(
        'Unknown persisted value "archived" in memories.status for id memory-1.',
      );
      expect(() => memories.listMemories({ teamId: "team-1" })).toThrow("memories.status");
      expect(() => jobRuns.getJobRunById("job-1")).toThrow(
        'Unknown persisted value "reindex_everything" in job_runs.type for id job-1.',
      );
    } finally {
      connection.close();
    }
  });

  it("rejects persisted metadata that is not a JSON object", async () => {
    const connection = await openMigratedMemoryDatabase();

    try {
      const auditEvents = createAuditEventRepository(connection);

      auditEvents.createAuditEvent({
        action: "memory_candidate_created",
        actorUserId: "user-1",
        createdAt: TIMESTAMP,
        id: "audit-1",
        metadata: { memoryId: "memory-1" },
        targetId: "memory-1",
        targetType: "memory",
        teamId: "team-1",
      });
      connection.prepare("UPDATE audit_events SET metadata_json = ? WHERE id = ?;").run('["memory-1"]', "audit-1");

      expect(() => auditEvents.listAuditEvents({ teamId: "team-1" })).toThrow("metadata must be a JSON object.");
    } finally {
      connection.close();
    }
  });

  it("lists each memory that a memory of the team supersedes, whatever the superseding memory's status", async () => {
    const connection = await openMigratedMemoryDatabase();

    try {
      const memories = createMemoryRepository(connection);
      const memory = (id: string, teamId: string, overrides: { status?: "draft"; supersedesMemoryId?: string } = {}) =>
        memories.createMemory({
          body: `${id} body.`,
          createdAt: TIMESTAMP,
          createdBy: "user-1",
          id,
          status: "approved",
          summary: `${id} summary.`,
          teamId,
          title: id,
          type: "decision",
          updatedAt: TIMESTAMP,
          visibility: "team",
          ...overrides,
        });

      memory("memory-old", "team-1");
      memory("memory-new", "team-1", { supersedesMemoryId: "memory-old" });
      memory("memory-newer", "team-1", { supersedesMemoryId: "memory-old" });
      memory("memory-proposal", "team-1", { status: "draft", supersedesMemoryId: "memory-new" });
      memory("memory-other-team", "team-2", { supersedesMemoryId: "memory-elsewhere" });

      expect(memories.listSupersededMemoryIds("team-1").sort()).toEqual(["memory-new", "memory-old"]);
      expect(memories.listSupersededMemoryIds("team-2")).toEqual(["memory-elsewhere"]);
      expect(memories.listSupersededMemoryIds("team-3")).toEqual([]);
    } finally {
      connection.close();
    }
  });
});

async function openMigratedMemoryDatabase(): Promise<SQLiteConnection> {
  const connection = await openSQLiteConnection({ databasePath: ":memory:" });

  for (const migration of await loadMigrations()) {
    connection.exec(migration.sql);
  }

  return connection;
}
