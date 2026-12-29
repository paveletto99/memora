import { mvpData } from "$lib/mvp-data";
import { webConfigLayer } from "$lib/server/config";
import { loadWorkbench } from "$lib/server/workbench";
import { describe, expect, it } from "@effect/vitest";
import { Effect, Logger, References } from "effect";

const config = webConfigLayer({
  MEMORA_WEB_GRAPHQL_ENDPOINT: "http://api.test/graphql",
  MEMORA_WEB_PROJECT_ID: "project-a",
  MEMORA_WEB_TEAM_ID: "team-a",
});

type CapturedLog = {
  readonly annotations: Readonly<Record<string, unknown>>;
  readonly level: string;
  readonly message: unknown;
};

// The runtime routes Effect logs to LogTape; tests capture them at the Effect logger instead.
function captureLogs() {
  const logs: Array<CapturedLog> = [];
  const layer = Logger.layer([
    Logger.make(({ fiber, logLevel, message }) => {
      logs.push({ annotations: fiber.getRef(References.CurrentLogAnnotations), level: logLevel, message });
    }),
  ]);

  return { layer, logs };
}

function sampleDataWarning(type: string, message: string): CapturedLog {
  return {
    annotations: { error: { message, type }, logCategory: "web.workbench" },
    level: "Warn",
    message: ["web_workbench_sample_data"],
  };
}

// A WebMvp response as the API returns it: nullable fields come back as null.
const liveData = {
  approvedMemories: [
    {
      body: "The API listens on port 4000.",
      confidence: "high",
      createdAt: "2026-11-20T09:00:00.000Z",
      createdBy: "user-ben",
      id: "mem-approved",
      projectId: "project-a",
      sourceArtifactId: null,
      sourceSpan: null,
      status: "approved",
      summary: "API port",
      teamId: "team-a",
      title: "API port is 4000",
      type: "project_fact",
      updatedAt: "2026-11-21T09:00:00.000Z",
      visibility: "org",
    },
  ],
  auditEvents: [
    {
      action: "skill_approved",
      actorUserId: "user-ben",
      createdAt: "2026-12-02T08:00:00.000Z",
      id: "audit-json",
      metadataJson: '{"isLatestApproved":true,"supersedesSkillId":null,"version":"2"}',
      projectId: "project-a",
      targetId: "skill-review",
      targetType: "skill",
      teamId: "team-a",
    },
    {
      action: "memory_rejected",
      actorUserId: "user-ben",
      createdAt: "2026-12-02T08:05:00.000Z",
      id: "audit-garbled",
      metadataJson: "{not json",
      projectId: null,
      targetId: "mem-draft",
      targetType: "memory",
      teamId: "team-a",
    },
    {
      action: "memory_approved",
      actorUserId: "user-ben",
      createdAt: "2026-12-02T08:10:00.000Z",
      id: "audit-bare",
      metadataJson: null,
      projectId: null,
      targetId: "mem-approved",
      targetType: "memory",
      teamId: "team-a",
    },
  ],
  jobRuns: [
    {
      attempts: 0,
      createdBy: null,
      errorMessage: null,
      finishedAt: null,
      id: "job-queued",
      maxAttempts: 3,
      memoryId: null,
      projectId: "project-a",
      queuedAt: "2026-12-03T07:00:00.000Z",
      sourceArtifactId: "art-session",
      startedAt: null,
      status: "queued",
      teamId: "team-a",
      type: "memory_candidate_extraction",
    },
    {
      attempts: 1,
      createdBy: "user-ana",
      errorMessage: null,
      finishedAt: "2026-12-03T06:01:00.000Z",
      id: "job-done",
      maxAttempts: 3,
      memoryId: "mem-approved",
      projectId: null,
      queuedAt: "2026-12-03T06:00:00.000Z",
      sourceArtifactId: null,
      startedAt: "2026-12-03T06:00:30.000Z",
      status: "succeeded",
      teamId: "team-a",
      type: "lexical_indexing",
    },
  ],
  memoryArtifacts: [
    {
      createdAt: "2026-12-01T09:00:00.000Z",
      createdBy: "user-ana",
      id: "art-session",
      projectId: "project-a",
      rawTextPath: "artifacts/art-session.txt",
      sourceType: "llm_thread",
      suggestedVisibility: "team",
      teamId: "team-a",
      title: "Build session",
      updatedAt: "2026-12-01T09:00:00.000Z",
    },
    {
      createdAt: "2026-12-01T09:30:00.000Z",
      createdBy: "user-ana",
      id: "art-notes",
      projectId: null,
      rawTextPath: "artifacts/art-notes.md",
      sourceType: "markdown",
      suggestedVisibility: "private",
      teamId: "team-a",
      title: "Loose notes",
      updatedAt: "2026-12-01T09:30:00.000Z",
    },
  ],
  memoryConflicts: [
    {
      conflictType: "contradictory_decision",
      explanation: "The draft and the approved memory disagree.",
      id: "conf-open",
      memoryAId: "mem-draft",
      memoryBId: "mem-approved",
      severity: "high",
      status: "open",
    },
    {
      conflictType: "stale_memory",
      explanation: "An older note was dismissed.",
      id: "conf-dismissed",
      memoryAId: "mem-draft",
      memoryBId: "mem-approved",
      severity: "low",
      status: "dismissed",
    },
  ],
  reviewQueue: [
    {
      body: "Run pnpm install before building.",
      confidence: null,
      createdAt: "2026-12-01T10:00:00.000Z",
      createdBy: "user-ana",
      id: "mem-draft",
      projectId: null,
      reviewNotes: null,
      sourceArtifactId: "art-session",
      sourceSpan: "turn 4",
      status: "draft",
      summary: "Install dependencies with pnpm.",
      teamId: "team-a",
      title: "Use pnpm",
      type: "procedure",
      updatedAt: "2026-12-01T11:00:00.000Z",
      visibility: "team",
    },
  ],
  skills: [
    {
      approvedAt: null,
      approvedBy: null,
      createdAt: "2026-12-01T12:00:00.000Z",
      createdBy: "user-ana",
      deprecatedAt: null,
      description: "Review memory candidates.",
      id: "skill-review",
      isLatestApproved: false,
      name: "review-candidates",
      ownerTeamId: "team-a",
      parentSkillId: "skill-review",
      projectId: null,
      promptTemplate: "Review {candidate}.",
      requiredTools: ["search_memories"],
      reviewNotes: null,
      sourceMemoryIds: ["mem-approved"],
      status: "draft",
      supersedesSkillId: null,
      updatedAt: "2026-12-01T12:00:00.000Z",
      version: "1",
    },
  ],
  traces: [
    {
      callerUserId: "user-ana",
      createdAt: "2026-12-02T09:00:00.000Z",
      denseResultIds: [],
      finalMemoryIds: ["mem-approved"],
      fusedResultIds: ["mem-approved"],
      id: "trace-port",
      lexicalResultIds: ["mem-approved"],
      omitted: { duplicate: 0, lowScore: 1, stale: 0, unauthorized: 2 },
      projectIds: null,
      query: "api port",
      teamId: "team-a",
    },
  ],
};

function recordingFetch(body: unknown) {
  const requests: Array<Request> = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    requests.push(new Request(input, init));
    return Response.json(body);
  };

  return { fetch, requests };
}

const unreachableApi: typeof globalThis.fetch = () => Promise.reject(new TypeError("fetch failed"));

describe("loadWorkbench", () => {
  it.effect("maps the live API response into the workbench data", () =>
    Effect.gen(function* () {
      const { fetch, requests } = recordingFetch({ data: liveData });
      const { layer, logs } = captureLogs();
      const workbench = yield* loadWorkbench(fetch).pipe(Effect.provide(config), Effect.provide(layer));

      const bodies = yield* Effect.promise(() => Promise.all(requests.map((request) => request.json())));
      expect(bodies).toMatchObject([{ variables: { projectId: "project-a", teamId: "team-a" } }]);
      expect(logs).toEqual([]);

      // toEqual treats missing keys as undefined, so a null that leaked through would fail here.
      expect(workbench).toEqual({
        approvedMemories: [
          {
            body: "The API listens on port 4000.",
            confidence: "high",
            id: "mem-approved",
            projectId: "project-a",
            sourceArtifactId: "artifact-unavailable",
            sourceSpan: "source span unavailable",
            status: "approved",
            summary: "API port",
            tags: ["project_fact", "org"],
            teamId: "team-a",
            title: "API port is 4000",
            type: "project_fact",
            updatedAt: "2026-11-21T09:00:00.000Z",
            visibility: "org",
          },
        ],
        artifacts: [
          {
            createdAt: "2026-12-01T09:00:00.000Z",
            createdBy: "user-ana",
            excerpt: "Install dependencies with pnpm.",
            id: "art-session",
            projectId: "project-a",
            rawTextPath: "artifacts/art-session.txt",
            sourceSpans: [{ id: "turn 4", label: "turn 4", text: "Run pnpm install before building." }],
            sourceType: "llm_thread",
            suggestedVisibility: "team",
            teamId: "team-a",
            title: "Build session",
            updatedAt: "2026-12-01T09:00:00.000Z",
          },
          {
            createdAt: "2026-12-01T09:30:00.000Z",
            createdBy: "user-ana",
            excerpt: "Raw source is stored at artifacts/art-notes.md.",
            id: "art-notes",
            rawTextPath: "artifacts/art-notes.md",
            sourceSpans: [],
            sourceType: "markdown",
            suggestedVisibility: "private",
            teamId: "team-a",
            title: "Loose notes",
            updatedAt: "2026-12-01T09:30:00.000Z",
          },
        ],
        auditEvents: [
          {
            action: "skill_approved",
            actorUserId: "user-ben",
            createdAt: "2026-12-02T08:00:00.000Z",
            id: "audit-json",
            metadata: { isLatestApproved: true, supersedesSkillId: null, version: "2" },
            projectId: "project-a",
            targetId: "skill-review",
            targetType: "skill",
            teamId: "team-a",
          },
          {
            action: "memory_rejected",
            actorUserId: "user-ben",
            createdAt: "2026-12-02T08:05:00.000Z",
            id: "audit-garbled",
            targetId: "mem-draft",
            targetType: "memory",
            teamId: "team-a",
          },
          {
            action: "memory_approved",
            actorUserId: "user-ben",
            createdAt: "2026-12-02T08:10:00.000Z",
            id: "audit-bare",
            targetId: "mem-approved",
            targetType: "memory",
            teamId: "team-a",
          },
        ],
        candidates: [
          {
            body: "Run pnpm install before building.",
            confidence: "medium",
            createdAt: "2026-12-01T10:00:00.000Z",
            createdBy: "user-ana",
            id: "mem-draft",
            possibleConflictIds: ["conf-open"],
            reviewerNotes: "No reviewer notes recorded yet.",
            riskFlags: [{ label: "contradictory decision", level: "high" }],
            sourceArtifactId: "art-session",
            sourceSpan: "turn 4",
            status: "draft",
            summary: "Install dependencies with pnpm.",
            teamId: "team-a",
            title: "Use pnpm",
            type: "procedure",
            updatedAt: "2026-12-01T11:00:00.000Z",
            visibility: "team",
          },
        ],
        conflicts: [
          {
            conflictType: "contradictory_decision",
            explanation: "The draft and the approved memory disagree.",
            id: "conf-open",
            memoryAId: "mem-draft",
            memoryBId: "mem-approved",
            recommendedAction:
              "Compare both records, then choose supersession, rejection, dismissal, or request changes.",
            severity: "high",
          },
          {
            conflictType: "stale_memory",
            explanation: "An older note was dismissed.",
            id: "conf-dismissed",
            memoryAId: "mem-draft",
            memoryBId: "mem-approved",
            recommendedAction: "Conflict was dismissed. Keep both records visible for provenance.",
            severity: "low",
          },
        ],
        jobs: [
          {
            attempts: 0,
            id: "job-queued",
            maxAttempts: 3,
            projectId: "project-a",
            queuedAt: "2026-12-03T07:00:00.000Z",
            sourceArtifactId: "art-session",
            status: "queued",
            teamId: "team-a",
            type: "memory_candidate_extraction",
          },
          {
            attempts: 1,
            createdBy: "user-ana",
            finishedAt: "2026-12-03T06:01:00.000Z",
            id: "job-done",
            maxAttempts: 3,
            memoryId: "mem-approved",
            queuedAt: "2026-12-03T06:00:00.000Z",
            startedAt: "2026-12-03T06:00:30.000Z",
            status: "succeeded",
            teamId: "team-a",
            type: "lexical_indexing",
          },
        ],
        searchResults: [
          {
            confidence: "high",
            denseRank: 1,
            excerpt: "API port",
            lexicalRank: 1,
            memoryId: "mem-approved",
            rerankScore: 0.9,
            rrfScore: 0.035,
            sourceArtifactId: "artifact-unavailable",
            sourceSpan: "source span unavailable",
            status: "approved",
            title: "API port is 4000",
            type: "project_fact",
            updatedAt: "2026-11-21T09:00:00.000Z",
            visibility: "org",
          },
        ],
        skills: [
          {
            createdAt: "2026-12-01T12:00:00.000Z",
            createdBy: "user-ana",
            description: "Review memory candidates.",
            id: "skill-review",
            isLatestApproved: false,
            name: "review-candidates",
            ownerTeamId: "team-a",
            parentSkillId: "skill-review",
            promptTemplate: "Review {candidate}.",
            requiredTools: ["search_memories"],
            sourceMemoryIds: ["mem-approved"],
            status: "draft",
            updatedAt: "2026-12-01T12:00:00.000Z",
            version: "1",
          },
        ],
        stats: { draftCandidates: 1, draftSkills: 1, openConflicts: 1, riskyCandidates: 1, workerJobs: 1 },
        traces: [
          {
            callerUserId: "user-ana",
            createdAt: "2026-12-02T09:00:00.000Z",
            denseResultIds: [],
            finalMemoryIds: ["mem-approved"],
            fusedResultIds: ["mem-approved"],
            id: "trace-port",
            lexicalResultIds: ["mem-approved"],
            omitted: { duplicate: 0, lowScore: 1, stale: 0, unauthorized: 2 },
            projectIds: [],
            query: "api port",
            teamId: "team-a",
          },
        ],
      });
    }),
  );

  it.effect("falls back to the sample data and warns when the response does not decode", () =>
    Effect.gen(function* () {
      const reviewQueue = liveData.reviewQueue.map((memory) => ({ ...memory, title: null }));
      const { fetch } = recordingFetch({ data: { ...liveData, reviewQueue } });
      const { layer, logs } = captureLogs();

      expect(yield* loadWorkbench(fetch).pipe(Effect.provide(config), Effect.provide(layer))).toBe(mvpData);
      expect(logs).toEqual([
        sampleDataWarning(
          "GraphqlDecodeError",
          'GraphQL response data does not match the query: Expected string\n  at ["reviewQueue"][0]["title"]',
        ),
      ]);
    }),
  );

  it.effect("falls back to the sample data and warns when the API is unreachable", () =>
    Effect.gen(function* () {
      const { layer, logs } = captureLogs();

      expect(yield* loadWorkbench(unreachableApi).pipe(Effect.provide(config), Effect.provide(layer))).toBe(mvpData);
      expect(logs).toEqual([sampleDataWarning("GraphqlTransportError", "fetch failed")]);
    }),
  );

  it.effect("falls back to the sample data and warns, without calling fetch, when no endpoint is set", () =>
    Effect.gen(function* () {
      const { fetch, requests } = recordingFetch({ data: liveData });
      const { layer, logs } = captureLogs();

      expect(yield* loadWorkbench(fetch).pipe(Effect.provide(webConfigLayer({})), Effect.provide(layer))).toBe(mvpData);
      expect(requests).toEqual([]);
      expect(logs).toEqual([
        sampleDataWarning(
          "GraphqlEndpointNotConfiguredError",
          "MEMORA_WEB_GRAPHQL_ENDPOINT or MEMORA_GRAPHQL_ENDPOINT is not configured.",
        ),
      ]);
    }),
  );
});
