import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  applyMigrations,
  createJobRunRepository,
  createMemoryArtifactRepository,
  createMemoryRepository,
  type JobRunRepository,
  type MemoryArtifactRepository,
  type MemoryRepository,
  openSQLiteConnection,
} from "@memora/db";
import type { MemorySearchService } from "@memora/retrieval";
import { describe, expect, it } from "vitest";
import { type CreatedMemoraGraphqlServer, createMemoraGraphqlServer } from "./server.js";

const CALLER = {
  projectIds: ["project-1"],
  teamId: "team-1",
  userId: "user-1",
} as const;
const NOW = "2026-05-25T12:00:00.000Z";
const TIMESTAMP = "2026-05-20T09:00:00.000Z";

type TestHarness = {
  cleanup(): Promise<void>;
  repositories: {
    jobRuns: JobRunRepository;
    memoryArtifacts: MemoryArtifactRepository;
    memories: MemoryRepository;
  };
  server: CreatedMemoraGraphqlServer;
};

type CreateHarnessOptions = {
  retrieval?: {
    memorySearch?: MemorySearchService;
  };
};

describe("createMemoraGraphqlServer", () => {
  it("fails with an actionable error when the database has not been migrated", async () => {
    const tempDirectory = await mkdtemp(join(tmpdir(), "memora-api-unmigrated-"));
    const databasePath = join(tempDirectory, "memora.sqlite");

    try {
      await expect(
        createMemoraGraphqlServer({
          databasePath,
        }),
      ).rejects.toThrow(
        `Unable to start Memora GraphQL API because the SQLite database at ${databasePath} is not migrated.`,
      );

      await expect(
        createMemoraGraphqlServer({
          databasePath,
        }),
      ).rejects.toThrow('Run "pnpm db:migrate"');
    } finally {
      await rm(tempDirectory, { force: true, recursive: true });
    }
  });

  it("returns scoped memory search results", async () => {
    const harness = await createHarness();

    try {
      harness.repositories.memories.createMemory({
        body: "GraphQL is for UI and admin workflows.",
        createdAt: TIMESTAMP,
        createdBy: "user-2",
        id: "memory-visible",
        projectId: "project-1",
        status: "approved",
        summary: "Use GraphQL for human-facing workflows.",
        teamId: "team-1",
        title: "GraphQL admin workflow",
        type: "decision",
        updatedAt: TIMESTAMP,
        visibility: "team",
      });
      harness.repositories.memories.createMemory({
        body: "This private memory should stay hidden.",
        createdAt: TIMESTAMP,
        createdBy: "another-user",
        id: "memory-private",
        projectId: "project-1",
        status: "approved",
        summary: "Private memory",
        teamId: "team-1",
        title: "Private guidance",
        type: "procedure",
        updatedAt: TIMESTAMP,
        visibility: "private",
      });
      harness.repositories.memories.createMemory({
        body: "This memory belongs to another project.",
        createdAt: TIMESTAMP,
        createdBy: "user-2",
        id: "memory-other-project",
        projectId: "project-2",
        status: "approved",
        summary: "Different project memory",
        teamId: "team-1",
        title: "Other project guidance",
        type: "procedure",
        updatedAt: TIMESTAMP,
        visibility: "team",
      });

      const result = await harness.server.executeOperation({
        caller: CALLER,
        query: `
          query SearchMemories($input: SearchMemoriesInput!) {
            searchMemories(input: $input) {
              id
              title
              status
            }
          }
        `,
        variables: {
          input: {
            query: "GraphQL",
            teamId: "team-1",
          },
        },
      });

      expect(result.errors).toBeUndefined();
      expect(result.data).toEqual({
        searchMemories: [
          {
            id: "memory-visible",
            status: "approved",
            title: "GraphQL admin workflow",
          },
        ],
      });
    } finally {
      await harness.cleanup();
    }
  });

  it("uses the injected retrieval search service when available", async () => {
    const searchCalls: Array<{ limit: number; query: string; teamId: string }> = [];
    const harness = await createHarness({
      retrieval: {
        memorySearch: {
          async searchMemories(input) {
            searchCalls.push({
              limit: input.limit,
              query: input.query,
              teamId: input.scope.teamId,
            });

            return [
              {
                memoryId: "memory-second",
                rank: 1,
                source: "hybrid",
              },
              {
                memoryId: "memory-first",
                rank: 2,
                source: "hybrid",
              },
            ];
          },
        },
      },
    });

    try {
      harness.repositories.memories.createMemory({
        body: "First retrieval-backed memory.",
        createdAt: TIMESTAMP,
        createdBy: "user-2",
        id: "memory-first",
        projectId: "project-1",
        status: "approved",
        summary: "First search result.",
        teamId: "team-1",
        title: "First result",
        type: "decision",
        updatedAt: TIMESTAMP,
        visibility: "team",
      });
      harness.repositories.memories.createMemory({
        body: "Second retrieval-backed memory.",
        createdAt: TIMESTAMP,
        createdBy: "user-2",
        id: "memory-second",
        projectId: "project-1",
        status: "approved",
        summary: "Second search result.",
        teamId: "team-1",
        title: "Second result",
        type: "decision",
        updatedAt: TIMESTAMP,
        visibility: "team",
      });

      const result = await harness.server.executeOperation({
        caller: CALLER,
        query: `
          query SearchMemories($input: SearchMemoriesInput!) {
            searchMemories(input: $input) {
              id
              title
            }
          }
        `,
        variables: {
          input: {
            limit: 2,
            query: "retrieval ready",
            teamId: "team-1",
          },
        },
      });

      expect(result.errors).toBeUndefined();
      expect(result.data).toEqual({
        searchMemories: [
          {
            id: "memory-second",
            title: "Second result",
          },
          {
            id: "memory-first",
            title: "First result",
          },
        ],
      });
      expect(searchCalls).toEqual([
        {
          limit: 2,
          query: "retrieval ready",
          teamId: "team-1",
        },
      ]);
    } finally {
      await harness.cleanup();
    }
  });

  it("returns null for an inaccessible private memory", async () => {
    const harness = await createHarness();

    try {
      harness.repositories.memories.createMemory({
        body: "Private team detail.",
        createdAt: TIMESTAMP,
        createdBy: "another-user",
        id: "memory-private",
        projectId: "project-1",
        status: "approved",
        summary: "Private memory",
        teamId: "team-1",
        title: "Private memory",
        type: "decision",
        updatedAt: TIMESTAMP,
        visibility: "private",
      });

      const result = await harness.server.executeOperation({
        caller: CALLER,
        query: `
          query Memory($id: ID!) {
            memory(id: $id) {
              id
              title
            }
          }
        `,
        variables: {
          id: "memory-private",
        },
      });

      expect(result.errors).toBeUndefined();
      expect(result.data).toEqual({
        memory: null,
      });
    } finally {
      await harness.cleanup();
    }
  });

  it("creates, lists, and reads scoped memory artifacts", async () => {
    const harness = await createHarness();

    try {
      const createResult = await harness.server.executeOperation({
        caller: CALLER,
        query: `
          mutation CreateMemoryArtifact($input: CreateMemoryArtifactInput!) {
            createMemoryArtifact(input: $input) {
              id
              sourceType
              title
              rawTextPath
              contentHash
              teamId
              projectId
              suggestedVisibility
              createdBy
            }
          }
        `,
        variables: {
          input: {
            contentHash: "sha256:artifact-1",
            projectId: "project-1",
            rawTextPath: "artifacts/team-1/project-1/artifact-1.md",
            sourceType: "llm_thread",
            suggestedVisibility: "team",
            teamId: "team-1",
            title: "Retrieval design thread",
          },
        },
      });

      expect(createResult.errors).toBeUndefined();

      const artifact = (
        createResult.data as {
          createMemoryArtifact: {
            id: string;
          };
        }
      ).createMemoryArtifact;

      expect(createResult.data).toMatchObject({
        createMemoryArtifact: {
          contentHash: "sha256:artifact-1",
          createdBy: CALLER.userId,
          projectId: "project-1",
          rawTextPath: "artifacts/team-1/project-1/artifact-1.md",
          sourceType: "llm_thread",
          suggestedVisibility: "team",
          teamId: "team-1",
          title: "Retrieval design thread",
        },
      });

      const listResult = await harness.server.executeOperation({
        caller: CALLER,
        query: `
          query MemoryArtifacts($input: ListMemoryArtifactsInput!) {
            memoryArtifacts(input: $input) {
              id
              title
              sourceType
            }
          }
        `,
        variables: {
          input: {
            projectId: "project-1",
            sourceType: "llm_thread",
            teamId: "team-1",
          },
        },
      });

      expect(listResult.errors).toBeUndefined();
      expect(listResult.data).toEqual({
        memoryArtifacts: [
          {
            id: artifact.id,
            sourceType: "llm_thread",
            title: "Retrieval design thread",
          },
        ],
      });

      const detailResult = await harness.server.executeOperation({
        caller: CALLER,
        query: `
          query MemoryArtifact($id: ID!) {
            memoryArtifact(id: $id) {
              id
              title
            }
          }
        `,
        variables: {
          id: artifact.id,
        },
      });

      expect(detailResult.errors).toBeUndefined();
      expect(detailResult.data).toEqual({
        memoryArtifact: {
          id: artifact.id,
          title: "Retrieval design thread",
        },
      });
    } finally {
      await harness.cleanup();
    }
  });

  it("does not expose inaccessible private artifacts", async () => {
    const harness = await createHarness();

    try {
      const privateArtifact = harness.repositories.memoryArtifacts.createMemoryArtifact({
        createdAt: TIMESTAMP,
        createdBy: "another-user",
        id: "artifact-private",
        projectId: "project-1",
        rawTextPath: "artifacts/team-1/project-1/private.md",
        sourceType: "manual_note",
        suggestedVisibility: "private",
        teamId: "team-1",
        title: "Private artifact",
        updatedAt: TIMESTAMP,
      });

      const detailResult = await harness.server.executeOperation({
        caller: CALLER,
        query: `
          query MemoryArtifact($id: ID!) {
            memoryArtifact(id: $id) {
              id
            }
          }
        `,
        variables: {
          id: privateArtifact.id,
        },
      });
      const listResult = await harness.server.executeOperation({
        caller: CALLER,
        query: `
          query MemoryArtifacts($input: ListMemoryArtifactsInput!) {
            memoryArtifacts(input: $input) {
              id
            }
          }
        `,
        variables: {
          input: {
            teamId: "team-1",
          },
        },
      });

      expect(detailResult.errors).toBeUndefined();
      expect(detailResult.data).toEqual({ memoryArtifact: null });
      expect(listResult.errors).toBeUndefined();
      expect(listResult.data).toEqual({ memoryArtifacts: [] });
    } finally {
      await harness.cleanup();
    }
  });

  it("enqueues, reads, and lists artifact extraction jobs", async () => {
    const harness = await createHarness();

    try {
      const artifact = harness.repositories.memoryArtifacts.createMemoryArtifact({
        createdAt: TIMESTAMP,
        createdBy: CALLER.userId,
        id: "artifact-extract-1",
        projectId: "project-1",
        rawTextPath: "artifacts/team-1/project-1/extract.md",
        sourceType: "llm_thread",
        suggestedVisibility: "team",
        teamId: "team-1",
        title: "Extraction source",
        updatedAt: TIMESTAMP,
      });

      const createResult = await harness.server.executeOperation({
        caller: CALLER,
        query: `
          mutation EnqueueExtraction($input: EnqueueMemoryCandidateExtractionJobInput!) {
            enqueueMemoryCandidateExtractionJob(input: $input) {
              id
              type
              status
              sourceArtifactId
              teamId
              projectId
              createdBy
              queuedAt
              attempts
              maxAttempts
            }
          }
        `,
        variables: {
          input: {
            maxAttempts: 5,
            sourceArtifactId: artifact.id,
            teamId: "team-1",
          },
        },
      });

      expect(createResult.errors).toBeUndefined();

      const createdJob = (
        createResult.data as {
          enqueueMemoryCandidateExtractionJob: {
            id: string;
          };
        }
      ).enqueueMemoryCandidateExtractionJob;

      expect(createResult.data).toMatchObject({
        enqueueMemoryCandidateExtractionJob: {
          attempts: 0,
          createdBy: CALLER.userId,
          maxAttempts: 5,
          projectId: "project-1",
          queuedAt: NOW,
          sourceArtifactId: artifact.id,
          status: "queued",
          teamId: "team-1",
          type: "memory_candidate_extraction",
        },
      });

      const duplicateResult = await harness.server.executeOperation({
        caller: CALLER,
        query: `
          mutation EnqueueExtraction($input: EnqueueMemoryCandidateExtractionJobInput!) {
            enqueueMemoryCandidateExtractionJob(input: $input) {
              id
            }
          }
        `,
        variables: {
          input: {
            sourceArtifactId: artifact.id,
            teamId: "team-1",
          },
        },
      });

      expect(duplicateResult.errors).toBeUndefined();
      expect(duplicateResult.data).toEqual({
        enqueueMemoryCandidateExtractionJob: {
          id: createdJob.id,
        },
      });

      const detailResult = await harness.server.executeOperation({
        caller: CALLER,
        query: `
          query JobRun($id: ID!) {
            jobRun(id: $id) {
              id
              type
              status
            }
          }
        `,
        variables: {
          id: createdJob.id,
        },
      });

      const listResult = await harness.server.executeOperation({
        caller: CALLER,
        query: `
          query JobRuns($input: ListJobRunsInput!) {
            jobRuns(input: $input) {
              id
              type
            }
          }
        `,
        variables: {
          input: {
            teamId: "team-1",
            type: "memory_candidate_extraction",
          },
        },
      });

      expect(detailResult.errors).toBeUndefined();
      expect(detailResult.data).toEqual({
        jobRun: {
          id: createdJob.id,
          status: "queued",
          type: "memory_candidate_extraction",
        },
      });
      expect(listResult.errors).toBeUndefined();
      expect(listResult.data).toEqual({
        jobRuns: [
          {
            id: createdJob.id,
            type: "memory_candidate_extraction",
          },
        ],
      });
    } finally {
      await harness.cleanup();
    }
  });

  it("does not enqueue extraction jobs for inaccessible private artifacts", async () => {
    const harness = await createHarness();

    try {
      harness.repositories.memoryArtifacts.createMemoryArtifact({
        createdAt: TIMESTAMP,
        createdBy: "another-user",
        id: "artifact-private-extraction",
        projectId: "project-1",
        rawTextPath: "artifacts/team-1/project-1/private-extraction.md",
        sourceType: "manual_note",
        suggestedVisibility: "private",
        teamId: "team-1",
        title: "Private extraction source",
        updatedAt: TIMESTAMP,
      });

      const result = await harness.server.executeOperation({
        caller: CALLER,
        query: `
          mutation EnqueueExtraction($input: EnqueueMemoryCandidateExtractionJobInput!) {
            enqueueMemoryCandidateExtractionJob(input: $input) {
              id
            }
          }
        `,
        variables: {
          input: {
            sourceArtifactId: "artifact-private-extraction",
            teamId: "team-1",
          },
        },
      });

      expect(result.errors?.[0]?.extensions?.code).toBe("UnauthorizedError");
      expect(harness.repositories.jobRuns.listJobRuns({ teamId: "team-1" })).toEqual([]);
    } finally {
      await harness.cleanup();
    }
  });

  it("enqueues approved memory indexing jobs in worker execution order", async () => {
    const harness = await createHarness();

    try {
      harness.repositories.memories.createMemory({
        body: "Approved memory should be chunked and vector indexed by background workers.",
        createdAt: TIMESTAMP,
        createdBy: CALLER.userId,
        id: "memory-approved-indexing",
        projectId: "project-1",
        status: "approved",
        summary: "Approved indexing source.",
        teamId: "team-1",
        title: "Approved indexing memory",
        type: "procedure",
        updatedAt: TIMESTAMP,
        visibility: "team",
      });

      const result = await harness.server.executeOperation({
        caller: CALLER,
        query: `
          mutation EnqueueIndexing($input: EnqueueMemoryIndexingJobsInput!) {
            enqueueMemoryIndexingJobs(input: $input) {
              id
              type
              status
              memoryId
              teamId
              projectId
              createdBy
              queuedAt
            }
          }
        `,
        variables: {
          input: {
            memoryId: "memory-approved-indexing",
            teamId: "team-1",
          },
        },
      });

      expect(result.errors).toBeUndefined();

      const jobs = (
        result.data as {
          enqueueMemoryIndexingJobs: Array<{ id: string; type: string }>;
        }
      ).enqueueMemoryIndexingJobs;

      expect(result.data).toMatchObject({
        enqueueMemoryIndexingJobs: [
          {
            createdBy: CALLER.userId,
            memoryId: "memory-approved-indexing",
            projectId: "project-1",
            queuedAt: NOW,
            status: "queued",
            teamId: "team-1",
            type: "memory_chunking",
          },
          {
            createdBy: CALLER.userId,
            memoryId: "memory-approved-indexing",
            projectId: "project-1",
            queuedAt: NOW,
            status: "queued",
            teamId: "team-1",
            type: "vector_indexing",
          },
        ],
      });

      const vectorJob = harness.repositories.jobRuns.getJobRunById(jobs[1].id);
      expect(vectorJob?.metadata).toEqual({
        dependsOnJobId: jobs[0].id,
      });
    } finally {
      await harness.cleanup();
    }
  });

  it("rejects indexing job enqueue requests for draft memory", async () => {
    const harness = await createHarness();

    try {
      harness.repositories.memories.createMemoryCandidate({
        body: "Draft memory should not be indexed.",
        createdAt: TIMESTAMP,
        createdBy: CALLER.userId,
        id: "memory-draft-indexing",
        projectId: "project-1",
        summary: "Draft indexing source.",
        teamId: "team-1",
        title: "Draft indexing memory",
        type: "open_question",
        updatedAt: TIMESTAMP,
        visibility: "team",
      });

      const result = await harness.server.executeOperation({
        caller: CALLER,
        query: `
          mutation EnqueueIndexing($input: EnqueueMemoryIndexingJobsInput!) {
            enqueueMemoryIndexingJobs(input: $input) {
              id
            }
          }
        `,
        variables: {
          input: {
            memoryId: "memory-draft-indexing",
            teamId: "team-1",
          },
        },
      });

      expect(result.errors?.[0]?.extensions?.code).toBe("ConflictError");
      expect(harness.repositories.jobRuns.listJobRuns({ teamId: "team-1" })).toEqual([]);
    } finally {
      await harness.cleanup();
    }
  });

  it("creates and approves a memory candidate", async () => {
    const harness = await createHarness();

    try {
      const createResult = await harness.server.executeOperation({
        caller: CALLER,
        query: `
          mutation CreateMemoryCandidate($input: CreateMemoryCandidateInput!) {
            createMemoryCandidate(input: $input) {
              id
              status
              sourceArtifactId
              title
              type
            }
          }
        `,
        variables: {
          input: {
            sourceArtifactId: "artifact-1",
            teamId: "team-1",
            visibility: "team",
          },
        },
      });

      expect(createResult.errors).toBeUndefined();

      const createdMemory = (
        createResult.data as {
          createMemoryCandidate: {
            id: string;
            sourceArtifactId: string;
            status: string;
            title: string;
            type: string;
          };
        }
      ).createMemoryCandidate;

      expect(createdMemory).toMatchObject({
        sourceArtifactId: "artifact-1",
        status: "draft",
        type: "open_question",
      });

      const approveResult = await harness.server.executeOperation({
        caller: CALLER,
        query: `
          mutation ApproveMemory($id: ID!) {
            approveMemory(id: $id, reviewNotes: "Looks durable and scoped correctly.") {
              id
              reviewedAt
              reviewedBy
              reviewNotes
              status
            }
          }
        `,
        variables: {
          id: createdMemory.id,
        },
      });

      expect(approveResult.errors).toBeUndefined();
      expect(approveResult.data).toEqual({
        approveMemory: {
          id: createdMemory.id,
          reviewedAt: NOW,
          reviewedBy: CALLER.userId,
          reviewNotes: "Looks durable and scoped correctly.",
          status: "approved",
        },
      });
    } finally {
      await harness.cleanup();
    }
  });

  it("rejects draft candidates and deprecates approved memories", async () => {
    const harness = await createHarness();

    try {
      harness.repositories.memories.createMemoryCandidate({
        body: "Draft body.",
        createdAt: TIMESTAMP,
        createdBy: CALLER.userId,
        id: "memory-draft",
        projectId: "project-1",
        sourceArtifactId: "artifact-2",
        summary: "Draft summary.",
        teamId: "team-1",
        title: "Draft candidate",
        type: "open_question",
        updatedAt: TIMESTAMP,
        visibility: "team",
      });
      harness.repositories.memories.createMemory({
        body: "Approved memory body.",
        createdAt: TIMESTAMP,
        createdBy: CALLER.userId,
        id: "memory-approved",
        projectId: "project-1",
        status: "approved",
        summary: "Approved summary.",
        teamId: "team-1",
        title: "Approved memory",
        type: "decision",
        updatedAt: TIMESTAMP,
        visibility: "team",
      });

      const rejectResult = await harness.server.executeOperation({
        caller: CALLER,
        query: `
          mutation RejectMemory($id: ID!) {
            rejectMemory(id: $id) {
              id
              status
            }
          }
        `,
        variables: {
          id: "memory-draft",
        },
      });
      const deprecateResult = await harness.server.executeOperation({
        caller: CALLER,
        query: `
          mutation DeprecateMemory($id: ID!) {
            deprecateMemory(id: $id) {
              id
              status
            }
          }
        `,
        variables: {
          id: "memory-approved",
        },
      });

      expect(rejectResult.errors).toBeUndefined();
      expect(rejectResult.data).toEqual({
        rejectMemory: {
          id: "memory-draft",
          status: "rejected",
        },
      });

      expect(deprecateResult.errors).toBeUndefined();
      expect(deprecateResult.data).toEqual({
        deprecateMemory: {
          id: "memory-approved",
          status: "deprecated",
        },
      });
    } finally {
      await harness.cleanup();
    }
  });
});

async function createHarness(options: CreateHarnessOptions = {}): Promise<TestHarness> {
  const tempDirectory = await mkdtemp(join(tmpdir(), "memora-api-"));
  const databasePath = join(tempDirectory, "memora.sqlite");

  await applyMigrations({
    databasePath,
  });

  const connection = await openSQLiteConnection({
    databasePath,
  });
  const repositories = {
    jobRuns: createJobRunRepository(connection),
    memoryArtifacts: createMemoryArtifactRepository(connection),
    memories: createMemoryRepository(connection),
  };
  const server = await createMemoraGraphqlServer({
    now: () => new Date(NOW),
    repositories: {
      jobRuns: repositories.jobRuns,
      memoryArtifacts: repositories.memoryArtifacts,
      memories: repositories.memories,
    },
    retrieval: options.retrieval,
  });

  return {
    async cleanup(): Promise<void> {
      await server.close();
      connection.close();
      await rm(tempDirectory, { force: true, recursive: true });
    },
    repositories: {
      jobRuns: repositories.jobRuns,
      memoryArtifacts: repositories.memoryArtifacts,
      memories: repositories.memories,
    },
    server,
  };
}
