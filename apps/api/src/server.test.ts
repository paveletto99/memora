import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  applyMigrations,
  createAuditEventRepository,
  createJobRunRepository,
  createMemoryArtifactRepository,
  createMemoryChunkRepository,
  createMemoryConflictRepository,
  createMemoryRepository,
  createRetrievalTraceRepository,
  createSkillRepository,
  openSQLiteConnection,
} from "@memora/db";
import type {
  AuditEventRepository,
  JobRunRepository,
  MemoryArtifactRepository,
  MemoryChunkRepository,
  MemoryConflictRepository,
  MemoryRepository,
  RetrievalTraceRepository,
  SkillRepository,
} from "@memora/db";
import type { MemorySearchService } from "@memora/retrieval";
import { Predicate } from "effect";
import type { ExecutionResult } from "graphql";
import { describe, expect, it } from "vitest";
import { createMemoraGraphqlServer } from "./server.js";
import type { CreatedMemoraGraphqlServer } from "./server.js";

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
    auditEvents: AuditEventRepository;
    jobRuns: JobRunRepository;
    memoryArtifacts: MemoryArtifactRepository;
    memoryChunks: MemoryChunkRepository;
    memoryConflicts: MemoryConflictRepository;
    memories: MemoryRepository;
    retrievalTraces: RetrievalTraceRepository;
    skills: SkillRepository;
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

  it("uses default hybrid retrieval search for indexed approved memory", async () => {
    const harness = await createHarness();

    try {
      harness.repositories.memories.createMemory({
        body: "Indexed memory body.",
        createdAt: TIMESTAMP,
        createdBy: "user-2",
        id: "memory-indexed",
        projectId: "project-1",
        status: "approved",
        summary: "Indexed retrieval trace summary.",
        teamId: "team-1",
        title: "Indexed retrieval trace",
        type: "decision",
        updatedAt: TIMESTAMP,
        visibility: "team",
      });
      harness.repositories.memoryChunks.createMemoryChunks([
        {
          chunkIndex: 0,
          chunkText: "Hybrid retrieval trace inspection should use indexed chunks.",
          createdAt: TIMESTAMP,
          id: "chunk-indexed-0",
          memoryId: "memory-indexed",
          memoryStatus: "approved",
          memoryType: "decision",
          projectId: "project-1",
          teamId: "team-1",
          updatedAt: TIMESTAMP,
        },
      ]);
      harness.repositories.memories.createMemory({
        body: "Hybrid retrieval trace inspection appears here too, but this memory is not chunked.",
        createdAt: TIMESTAMP,
        createdBy: "user-2",
        id: "memory-unchunked",
        projectId: "project-1",
        status: "approved",
        summary: "Unchunked fallback candidate.",
        teamId: "team-1",
        title: "Unchunked memory",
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
            projectId: "project-1",
            query: "hybrid retrieval trace inspection",
            teamId: "team-1",
          },
        },
      });

      expect(result.errors).toBeUndefined();
      expect(result.data).toEqual({
        searchMemories: [
          {
            id: "memory-indexed",
            title: "Indexed retrieval trace",
          },
        ],
      });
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

      const artifactId = returnedId(createResult, "createMemoryArtifact");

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
            id: artifactId,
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
          id: artifactId,
        },
      });

      expect(detailResult.errors).toBeUndefined();
      expect(detailResult.data).toEqual({
        memoryArtifact: {
          id: artifactId,
          title: "Retrieval design thread",
        },
      });
    } finally {
      await harness.cleanup();
    }
  });

  it("rejects artifact paths that could lead outside the worker's artifact root", async () => {
    const harness = await createHarness();

    try {
      for (const rawTextPath of [
        "../secret.md",
        "notes/../../secret.md",
        "/etc/os-release",
        String.raw`C:\secret.md`,
      ]) {
        const result = await harness.server.executeOperation({
          caller: CALLER,
          query: `
            mutation CreateMemoryArtifact($input: CreateMemoryArtifactInput!) {
              createMemoryArtifact(input: $input) {
                id
              }
            }
          `,
          variables: {
            input: {
              rawTextPath,
              sourceType: "llm_thread",
              suggestedVisibility: "team",
              teamId: "team-1",
              title: "Escaping artifact",
            },
          },
        });

        expect(result.errors).toEqual([
          expect.objectContaining({
            extensions: { code: "ValidationError" },
            message: "rawTextPath: Must be a relative path inside the artifact root",
          }),
        ]);
      }

      expect(harness.repositories.memoryArtifacts.listMemoryArtifacts({ teamId: "team-1" })).toEqual([]);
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

      const createdJobId = returnedId(createResult, "enqueueMemoryCandidateExtractionJob");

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
          id: createdJobId,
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
          id: createdJobId,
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
          id: createdJobId,
          status: "queued",
          type: "memory_candidate_extraction",
        },
      });
      expect(listResult.errors).toBeUndefined();
      expect(listResult.data).toEqual({
        jobRuns: [
          {
            id: createdJobId,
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

      const [chunkingJobId, vectorJobId] = returnedIds(result, "enqueueMemoryIndexingJobs");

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

      const vectorJob = harness.repositories.jobRuns.getJobRunById(vectorJobId);
      expect(vectorJob?.metadata).toEqual({
        dependsOnJobId: chunkingJobId,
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

      const createdMemoryId = returnedId(createResult, "createMemoryCandidate");

      expect(createResult.data).toMatchObject({
        createMemoryCandidate: {
          sourceArtifactId: "artifact-1",
          status: "draft",
          type: "open_question",
        },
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
          id: createdMemoryId,
        },
      });

      expect(approveResult.errors).toBeUndefined();
      expect(approveResult.data).toEqual({
        approveMemory: {
          id: createdMemoryId,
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

  it("returns scoped workbench resources for review, conflict, skill, trace, and audit views", async () => {
    const harness = await createHarness();

    try {
      harness.repositories.memories.createMemoryCandidate({
        body: "Draft candidate body.",
        createdAt: TIMESTAMP,
        createdBy: CALLER.userId,
        id: "memory-draft-workbench",
        projectId: "project-1",
        sourceArtifactId: "artifact-workbench",
        sourceSpan: "turns 1-3",
        summary: "Draft candidate summary.",
        teamId: "team-1",
        title: "Draft workbench candidate",
        type: "procedure",
        updatedAt: TIMESTAMP,
        visibility: "team",
      });
      harness.repositories.memories.createMemory({
        body: "Approved memory body.",
        createdAt: TIMESTAMP,
        createdBy: "user-2",
        id: "memory-approved-workbench",
        projectId: "project-1",
        sourceArtifactId: "artifact-workbench",
        status: "approved",
        summary: "Approved memory summary.",
        teamId: "team-1",
        title: "Approved workbench memory",
        type: "decision",
        updatedAt: TIMESTAMP,
        visibility: "team",
      });
      harness.repositories.memoryConflicts.createMemoryConflict({
        conflictType: "ambiguous_guidance",
        detectedAt: TIMESTAMP,
        explanation: "The draft and approved memory need reviewer comparison.",
        id: "conflict-workbench",
        memoryAId: "memory-draft-workbench",
        memoryBId: "memory-approved-workbench",
        projectId: "project-1",
        severity: "medium",
        status: "open",
        teamId: "team-1",
      });
      harness.repositories.skills.createSkill({
        createdAt: TIMESTAMP,
        createdBy: CALLER.userId,
        description: "Review retrieval workbench changes.",
        id: "skill-workbench",
        name: "workbench-review",
        ownerTeamId: "team-1",
        projectId: "project-1",
        promptTemplate: "Review scope, provenance, and auditability.",
        requiredTools: ["read_file"],
        sourceMemoryIds: ["memory-approved-workbench"],
        status: "draft",
        updatedAt: TIMESTAMP,
        version: "0.1.0",
      });
      harness.repositories.retrievalTraces.createRetrievalTrace({
        callerUserId: CALLER.userId,
        createdAt: TIMESTAMP,
        denseResultIds: ["memory-approved-workbench"],
        finalMemoryIds: ["memory-approved-workbench"],
        fusedResultIds: ["memory-approved-workbench"],
        id: "trace-workbench",
        lexicalResultIds: ["memory-approved-workbench"],
        metadata: {
          denseResultCount: 1,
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
          lowScore: 1,
          stale: 0,
          unauthorized: 0,
        },
        projectIds: ["project-1"],
        query: "review workbench scope",
        teamId: "team-1",
      });
      harness.repositories.auditEvents.createAuditEvent({
        action: "retrieval_trace_created",
        actorUserId: CALLER.userId,
        createdAt: TIMESTAMP,
        id: "audit-workbench",
        metadata: {
          finalMemoryCount: 1,
        },
        projectId: "project-1",
        targetId: "trace-workbench",
        targetType: "retrieval_trace",
        teamId: "team-1",
      });

      const result = await harness.server.executeOperation({
        caller: CALLER,
        query: `
          query Workbench($teamId: ID!, $projectId: ID!) {
            reviewQueue: searchMemories(input: { teamId: $teamId, projectId: $projectId, status: draft }) {
              id
              status
              title
            }
            memoryConflicts(input: { teamId: $teamId, projectId: $projectId, status: open }) {
              id
              memoryAId
              memoryBId
              status
            }
            skills(input: { ownerTeamId: $teamId, projectId: $projectId, status: draft }) {
              id
              status
              name
            }
            retrievalTraces(input: { teamId: $teamId, projectId: $projectId }) {
              id
              finalMemoryIds
              finalMemories {
                id
                title
                type
              }
              metadata {
                denseResultCount
                finalMemoryCount
                intent
                lexicalResultCount
              }
              omitted {
                lowScore
              }
            }
            auditEvents(input: { teamId: $teamId, projectId: $projectId }) {
              id
              metadataJson
              targetType
            }
          }
        `,
        variables: {
          projectId: "project-1",
          teamId: "team-1",
        },
      });

      expect(result.errors).toBeUndefined();
      expect(result.data).toEqual({
        auditEvents: [
          {
            id: "audit-workbench",
            metadataJson: JSON.stringify({ finalMemoryCount: 1 }),
            targetType: "retrieval_trace",
          },
        ],
        memoryConflicts: [
          {
            id: "conflict-workbench",
            memoryAId: "memory-draft-workbench",
            memoryBId: "memory-approved-workbench",
            status: "open",
          },
        ],
        retrievalTraces: [
          {
            finalMemories: [
              {
                id: "memory-approved-workbench",
                title: "Approved workbench memory",
                type: "decision",
              },
            ],
            finalMemoryIds: ["memory-approved-workbench"],
            id: "trace-workbench",
            metadata: {
              denseResultCount: 1,
              finalMemoryCount: 1,
              intent: "conceptual_lookup",
              lexicalResultCount: 1,
            },
            omitted: {
              lowScore: 1,
            },
          },
        ],
        reviewQueue: [
          {
            id: "memory-draft-workbench",
            status: "draft",
            title: "Draft workbench candidate",
          },
        ],
        skills: [
          {
            id: "skill-workbench",
            name: "workbench-review",
            status: "draft",
          },
        ],
      });
    } finally {
      await harness.cleanup();
    }
  });

  it("does not expose retrieval traces outside caller project scope", async () => {
    const harness = await createHarness();

    try {
      harness.repositories.memories.createMemory({
        body: "Project 2 memory body.",
        createdAt: TIMESTAMP,
        createdBy: "user-2",
        id: "memory-project-2-trace",
        projectId: "project-2",
        status: "approved",
        summary: "Project 2 trace memory.",
        teamId: "team-1",
        title: "Project 2 trace memory",
        type: "decision",
        updatedAt: TIMESTAMP,
        visibility: "team",
      });
      harness.repositories.retrievalTraces.createRetrievalTrace({
        callerUserId: "agent-2",
        createdAt: TIMESTAMP,
        denseResultIds: ["chunk-project-2"],
        finalMemoryIds: ["memory-project-2-trace"],
        fusedResultIds: ["chunk-project-2"],
        id: "trace-project-2",
        lexicalResultIds: [],
        omitted: {
          duplicate: 0,
          lowScore: 0,
          stale: 0,
          unauthorized: 0,
        },
        projectIds: ["project-2"],
        query: "project 2 retrieval",
        teamId: "team-1",
      });

      const result = await harness.server.executeOperation({
        caller: CALLER,
        query: `
          query TraceScope($id: ID!) {
            retrievalTrace(id: $id) {
              id
            }
            retrievalTraces(input: { teamId: "team-1" }) {
              id
            }
          }
        `,
        variables: {
          id: "trace-project-2",
        },
      });

      expect(result.errors).toBeUndefined();
      expect(result.data).toEqual({
        retrievalTrace: null,
        retrievalTraces: [],
      });
    } finally {
      await harness.cleanup();
    }
  });

  it("creates and approves a skill version with predecessor deprecation and audit events", async () => {
    const harness = await createHarness();

    try {
      harness.repositories.skills.createSkill({
        approvedAt: TIMESTAMP,
        approvedBy: "reviewer-1",
        createdAt: TIMESTAMP,
        createdBy: CALLER.userId,
        description: "Review retrieval changes for scope and auditability.",
        id: "skill-version-root",
        isLatestApproved: true,
        name: "retrieval-review",
        ownerTeamId: "team-1",
        projectId: "project-1",
        promptTemplate: "Review retrieval scope and traces.",
        requiredTools: ["read_file"],
        sourceMemoryIds: ["memory-approved-workbench"],
        status: "approved",
        updatedAt: TIMESTAMP,
        version: "0.1.0",
      });

      const createResult = await harness.server.executeOperation({
        caller: CALLER,
        query: `
          mutation CreateSkillVersion($input: CreateSkillVersionInput!) {
            createSkillVersion(input: $input) {
              id
              isLatestApproved
              parentSkillId
              status
              supersedesSkillId
              version
            }
          }
        `,
        variables: {
          input: {
            baseSkillId: "skill-version-root",
            promptTemplate: "Review retrieval scope, traces, and source memory provenance.",
          },
        },
      });

      expect(createResult.errors).toBeUndefined();
      const draftSkillId = returnedId(createResult, "createSkillVersion");
      expect(createResult.data).toEqual({
        createSkillVersion: {
          id: draftSkillId,
          isLatestApproved: false,
          parentSkillId: "skill-version-root",
          status: "draft",
          supersedesSkillId: "skill-version-root",
          version: "0.1.1",
        },
      });

      const approveResult = await harness.server.executeOperation({
        caller: CALLER,
        query: `
          mutation ApproveSkillVersion($id: ID!, $reviewNotes: String) {
            approveSkill(id: $id, reviewNotes: $reviewNotes) {
              approvedAt
              approvedBy
              id
              isLatestApproved
              reviewNotes
              status
              version
            }
          }
        `,
        variables: {
          id: draftSkillId,
          reviewNotes: "Approved after checking source provenance.",
        },
      });

      expect(approveResult.errors).toBeUndefined();
      expect(approveResult.data).toEqual({
        approveSkill: {
          approvedAt: NOW,
          approvedBy: CALLER.userId,
          id: draftSkillId,
          isLatestApproved: true,
          reviewNotes: "Approved after checking source provenance.",
          status: "approved",
          version: "0.1.1",
        },
      });
      expect(harness.repositories.skills.getSkillById("skill-version-root")).toMatchObject({
        id: "skill-version-root",
        isLatestApproved: false,
        status: "deprecated",
      });
      expect(harness.repositories.auditEvents.listAuditEvents({ targetType: "skill", teamId: "team-1" })).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ action: "skill_version_created", targetId: draftSkillId }),
          expect.objectContaining({ action: "skill_approved", targetId: draftSkillId }),
          expect.objectContaining({ action: "skill_deprecated", targetId: "skill-version-root" }),
        ]),
      );
    } finally {
      await harness.cleanup();
    }
  });

  it("rejects out-of-scope memory approval without changing candidate state", async () => {
    const harness = await createHarness();

    try {
      harness.repositories.memories.createMemoryCandidate({
        body: "Project 2 draft body.",
        createdAt: TIMESTAMP,
        createdBy: "user-2",
        id: "memory-project-2-draft",
        projectId: "project-2",
        summary: "Project 2 draft summary.",
        teamId: "team-1",
        title: "Project 2 draft",
        type: "open_question",
        updatedAt: TIMESTAMP,
        visibility: "team",
      });

      const result = await harness.server.executeOperation({
        caller: CALLER,
        query: `
          mutation ApproveMemory($id: ID!) {
            approveMemory(id: $id) {
              id
              status
            }
          }
        `,
        variables: {
          id: "memory-project-2-draft",
        },
      });

      expect(result.errors?.[0]?.extensions?.code).toBe("UnauthorizedError");
      expect(harness.repositories.memories.getMemoryById("memory-project-2-draft")).toMatchObject({
        id: "memory-project-2-draft",
        reviewedAt: undefined,
        reviewedBy: undefined,
        status: "draft",
      });
    } finally {
      await harness.cleanup();
    }
  });

  it("updates draft candidates and resolves review resources through explicit mutations", async () => {
    const harness = await createHarness();

    try {
      harness.repositories.memories.createMemoryCandidate({
        body: "Original draft body.",
        createdAt: TIMESTAMP,
        createdBy: CALLER.userId,
        id: "memory-draft-mutation",
        projectId: "project-1",
        summary: "Original summary.",
        teamId: "team-1",
        title: "Original draft",
        type: "open_question",
        updatedAt: TIMESTAMP,
        visibility: "team",
      });
      harness.repositories.memories.createMemory({
        body: "Approved comparison body.",
        createdAt: TIMESTAMP,
        createdBy: CALLER.userId,
        id: "memory-approved-mutation",
        projectId: "project-1",
        status: "approved",
        summary: "Approved summary.",
        teamId: "team-1",
        title: "Approved comparison",
        type: "decision",
        updatedAt: TIMESTAMP,
        visibility: "team",
      });
      harness.repositories.memoryConflicts.createMemoryConflict({
        conflictType: "stale_memory",
        detectedAt: TIMESTAMP,
        explanation: "Draft should supersede or be rejected.",
        id: "conflict-mutation",
        memoryAId: "memory-draft-mutation",
        memoryBId: "memory-approved-mutation",
        projectId: "project-1",
        severity: "high",
        status: "open",
        teamId: "team-1",
      });
      harness.repositories.skills.createSkill({
        createdAt: TIMESTAMP,
        createdBy: CALLER.userId,
        description: "Draft skill.",
        id: "skill-mutation",
        name: "draft-skill",
        ownerTeamId: "team-1",
        projectId: "project-1",
        promptTemplate: "Do the reviewed thing.",
        requiredTools: ["read_file"],
        sourceMemoryIds: ["memory-approved-mutation"],
        status: "draft",
        updatedAt: TIMESTAMP,
        version: "0.1.0",
      });

      const result = await harness.server.executeOperation({
        caller: CALLER,
        query: `
          mutation ReviewActions(
            $candidate: UpdateMemoryCandidateInput!
            $conflict: UpdateMemoryConflictStatusInput!
            $skillId: ID!
          ) {
            updateMemoryCandidate(input: $candidate) {
              id
              confidence
              reviewNotes
              title
              type
              visibility
            }
            resolveMemoryConflict(input: $conflict) {
              id
              resolvedAt
              resolvedBy
              resolutionNotes
              status
            }
            approveSkill(id: $skillId) {
              approvedAt
              approvedBy
              id
              status
            }
          }
        `,
        variables: {
          candidate: {
            body: "Updated durable body.",
            confidence: "high",
            id: "memory-draft-mutation",
            reviewNotes: "Ready after edit.",
            summary: "Updated summary.",
            title: "Updated draft",
            type: "procedure",
            visibility: "org",
          },
          conflict: {
            id: "conflict-mutation",
            resolutionNotes: "Supersession accepted.",
          },
          skillId: "skill-mutation",
        },
      });

      expect(result.errors).toBeUndefined();
      expect(result.data).toEqual({
        approveSkill: {
          approvedAt: NOW,
          approvedBy: CALLER.userId,
          id: "skill-mutation",
          status: "approved",
        },
        resolveMemoryConflict: {
          id: "conflict-mutation",
          resolvedAt: NOW,
          resolvedBy: CALLER.userId,
          resolutionNotes: "Supersession accepted.",
          status: "resolved",
        },
        updateMemoryCandidate: {
          confidence: "high",
          id: "memory-draft-mutation",
          reviewNotes: "Ready after edit.",
          title: "Updated draft",
          type: "procedure",
          visibility: "org",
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
    auditEvents: createAuditEventRepository(connection),
    jobRuns: createJobRunRepository(connection),
    memoryArtifacts: createMemoryArtifactRepository(connection),
    memoryChunks: createMemoryChunkRepository(connection),
    memoryConflicts: createMemoryConflictRepository(connection),
    memories: createMemoryRepository(connection),
    retrievalTraces: createRetrievalTraceRepository(connection),
    skills: createSkillRepository(connection),
  };
  const server = await createMemoraGraphqlServer({
    now: () => new Date(NOW),
    repositories,
    retrieval: options.retrieval,
  });

  return {
    async cleanup(): Promise<void> {
      await server.close();
      connection.close();
      await rm(tempDirectory, { force: true, recursive: true });
    },
    repositories: {
      auditEvents: repositories.auditEvents,
      jobRuns: repositories.jobRuns,
      memoryArtifacts: repositories.memoryArtifacts,
      memoryChunks: repositories.memoryChunks,
      memoryConflicts: repositories.memoryConflicts,
      memories: repositories.memories,
      retrievalTraces: repositories.retrievalTraces,
      skills: repositories.skills,
    },
    server,
  };
}

// The id of the record an operation returned in `field`.
function returnedId(result: ExecutionResult, field: string): string {
  return readId(result.data?.[field], field);
}

// The ids of the records an operation returned as a list in `field`, in order.
function returnedIds(result: ExecutionResult, field: string): Array<string> {
  const records = result.data?.[field];

  if (!Array.isArray(records)) {
    throw new Error(`${field} did not return a list.`);
  }

  return records.map((record: unknown) => readId(record, field));
}

function readId(record: unknown, field: string): string {
  if (!Predicate.hasProperty(record, "id") || !Predicate.isString(record.id)) {
    throw new Error(`${field} did not return a record with a string id.`);
  }

  return record.id;
}
