export type WorkbenchView = "review" | "artifact" | "editor" | "search" | "conflicts" | "skills" | "jobs" | "audit";

export type MemoryType =
  | "decision"
  | "procedure"
  | "project_fact"
  | "coding_convention"
  | "failure_lesson"
  | "prompt_pattern"
  | "skill_candidate"
  | "open_question";

export type MemoryStatus = "draft" | "approved" | "deprecated" | "rejected";
export type WorkerJobStatus = "queued" | "running" | "succeeded" | "failed" | "canceled";
export type WorkerJobType =
  | "artifact_ingestion"
  | "memory_candidate_extraction"
  | "memory_chunking"
  | "embedding_generation"
  | "lexical_indexing"
  | "vector_indexing"
  | "conflict_detection"
  | "retrieval_evaluation"
  | "skill_candidate_generation";
export type MemoryVisibility = "private" | "team" | "org";
export type MemoryConfidence = "low" | "medium" | "high";
export type RiskLevel = "low" | "medium" | "high";
export type BadgeTone = "neutral" | "success" | "warning" | "danger" | "accent" | "violet";

export type ReviewCandidate = {
  id: string;
  type: MemoryType;
  title: string;
  summary: string;
  body: string;
  status: "draft";
  visibility: MemoryVisibility;
  confidence: MemoryConfidence;
  teamId: string;
  projectId?: string;
  sourceArtifactId: string;
  sourceSpan: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  riskFlags: Array<{
    label: string;
    level: RiskLevel;
  }>;
  possibleConflictIds: Array<string>;
  reviewerNotes: string;
};

export type MemoryArtifact = {
  id: string;
  sourceType: "llm_thread" | "markdown" | "document" | "manual_note";
  title: string;
  rawTextPath: string;
  createdBy: string;
  teamId: string;
  projectId?: string;
  suggestedVisibility: MemoryVisibility;
  createdAt: string;
  updatedAt: string;
  excerpt: string;
  sourceSpans: Array<{
    id: string;
    label: string;
    text: string;
  }>;
};

export type ApprovedMemory = {
  id: string;
  type: MemoryType;
  title: string;
  summary: string;
  body: string;
  status: "approved" | "deprecated";
  visibility: MemoryVisibility;
  confidence: MemoryConfidence;
  teamId: string;
  projectId?: string;
  sourceArtifactId: string;
  sourceSpan: string;
  tags: Array<string>;
  updatedAt: string;
};

export type MemoryConflict = {
  id: string;
  memoryAId: string;
  memoryBId: string;
  conflictType:
    | "contradictory_decision"
    | "superseded_memory"
    | "scope_mismatch"
    | "stale_memory"
    | "ambiguous_guidance";
  severity: RiskLevel;
  explanation: string;
  recommendedAction: string;
};

export type SkillDraft = {
  id: string;
  name: string;
  version: string;
  description: string;
  promptTemplate: string;
  requiredTools: Array<string>;
  sourceMemoryIds: Array<string>;
  ownerTeamId: string;
  projectId?: string;
  parentSkillId: string;
  supersedesSkillId?: string;
  isLatestApproved: boolean;
  status: "draft" | "approved" | "deprecated" | "rejected";
  createdBy: string;
  createdAt: string;
  approvedBy?: string;
  approvedAt?: string;
  deprecatedAt?: string;
  reviewNotes?: string;
  updatedAt: string;
};

export type SearchResult = {
  memoryId: string;
  title: string;
  type: MemoryType;
  status: "approved" | "deprecated";
  visibility: MemoryVisibility;
  confidence: MemoryConfidence;
  excerpt: string;
  sourceArtifactId: string;
  sourceSpan: string;
  lexicalRank: number;
  denseRank: number;
  rrfScore: number;
  rerankScore: number;
  updatedAt: string;
};

export type RetrievalTrace = {
  id: string;
  query: string;
  callerUserId: string;
  teamId: string;
  projectIds: Array<string>;
  lexicalResultIds: Array<string>;
  denseResultIds: Array<string>;
  fusedResultIds: Array<string>;
  finalMemoryIds: Array<string>;
  omitted: {
    lowScore: number;
    unauthorized: number;
    stale: number;
    duplicate: number;
  };
  createdAt: string;
};

export type AuditEvent = {
  id: string;
  action: string;
  targetType: string;
  targetId: string;
  actorUserId: string;
  teamId: string;
  projectId?: string;
  createdAt: string;
  metadata?: Record<string, string | number>;
};

export type WorkerJob = {
  attempts: number;
  createdBy?: string;
  errorMessage?: string;
  finishedAt?: string;
  id: string;
  maxAttempts: number;
  memoryId?: string;
  projectId?: string;
  queuedAt: string;
  sourceArtifactId?: string;
  startedAt?: string;
  status: WorkerJobStatus;
  teamId: string;
  type: WorkerJobType;
};

export type EditorDraft = {
  candidateId: string;
  title: string;
  type: MemoryType;
  summary: string;
  body: string;
  visibility: MemoryVisibility;
  confidence: MemoryConfidence;
  reviewerNotes: string;
};

export type MvpData = {
  stats: {
    draftCandidates: number;
    riskyCandidates: number;
    openConflicts: number;
    draftSkills: number;
    workerJobs: number;
  };
  candidates: Array<ReviewCandidate>;
  artifacts: Array<MemoryArtifact>;
  approvedMemories: Array<ApprovedMemory>;
  conflicts: Array<MemoryConflict>;
  skills: Array<SkillDraft>;
  searchResults: Array<SearchResult>;
  traces: Array<RetrievalTrace>;
  auditEvents: Array<AuditEvent>;
  jobs: Array<WorkerJob>;
};

export function createEditorDraft(candidate: ReviewCandidate): EditorDraft {
  return {
    body: candidate.body,
    candidateId: candidate.id,
    confidence: candidate.confidence,
    reviewerNotes: candidate.reviewerNotes,
    summary: candidate.summary,
    title: candidate.title,
    type: candidate.type,
    visibility: candidate.visibility,
  };
}

export const mvpData: MvpData = {
  stats: {
    draftCandidates: 18,
    draftSkills: 1,
    openConflicts: 4,
    riskyCandidates: 5,
    workerJobs: 3,
  },
  candidates: [
    {
      body: "When the DB package changes repository exports, build @memora/db before running worker tests because worker imports @memora/db through dist-backed package exports.",
      confidence: "high",
      createdAt: "2026-06-03T08:18:00.000Z",
      createdBy: "alex.chen",
      id: "cand-db-build-before-worker-tests",
      possibleConflictIds: ["conf-worker-build-order"],
      projectId: "memora",
      reviewerNotes: "Confirm this stays true after the package export cleanup lands.",
      riskFlags: [{ label: "Build order", level: "medium" }],
      sourceArtifactId: "art-worker-test-session",
      sourceSpan: "turns 18-23",
      status: "draft",
      summary: "Worker tests depend on fresh @memora/db dist output after DB repository changes.",
      teamId: "team-context-engine",
      title: "Build DB before worker tests after repository changes",
      type: "procedure",
      updatedAt: "2026-06-03T09:26:00.000Z",
      visibility: "team",
    },
    {
      body: "Raw LLM threads should be stored as MemoryArtifact and never indexed directly. Durable candidates must be extracted, reviewed, approved, chunked, embedded, and indexed before default retrieval.",
      confidence: "high",
      createdAt: "2026-06-02T14:35:00.000Z",
      createdBy: "mira.patel",
      id: "cand-raw-thread-lifecycle",
      possibleConflictIds: [],
      projectId: "memora",
      reviewerNotes: "Matches root architecture docs and repository instructions.",
      riskFlags: [],
      sourceArtifactId: "art-architecture-review",
      sourceSpan: "notes 4-9",
      status: "draft",
      summary: "Raw source artifacts are not approved memory and are excluded from default retrieval.",
      teamId: "team-context-engine",
      title: "Keep raw LLM threads out of default retrieval",
      type: "decision",
      updatedAt: "2026-06-03T07:11:00.000Z",
      visibility: "org",
    },
    {
      body: "For retrieval diagnostics, show query, scope, final memory IDs, omitted counts, timestamp, and retrieval path. Dense scores and internal metadata should be visible only to roles allowed to debug retrieval.",
      confidence: "medium",
      createdAt: "2026-06-01T18:04:00.000Z",
      createdBy: "sam.rivera",
      id: "cand-trace-safe-metadata",
      possibleConflictIds: ["conf-trace-metadata"],
      projectId: "memora",
      reviewerNotes: "Needs product confirmation for role names.",
      riskFlags: [
        { label: "Authorization", level: "high" },
        { label: "Sensitive metadata", level: "medium" },
      ],
      sourceArtifactId: "art-retrieval-audit-thread",
      sourceSpan: "messages 31-36",
      status: "draft",
      summary:
        "Trace views should expose safe audit metadata and hide sensitive retrieval internals unless authorized.",
      teamId: "team-context-engine",
      title: "Gate retrieval diagnostics by role",
      type: "coding_convention",
      updatedAt: "2026-06-03T06:42:00.000Z",
      visibility: "team",
    },
  ],
  artifacts: [
    {
      createdAt: "2026-06-03T08:04:00.000Z",
      createdBy: "alex.chen",
      excerpt:
        "The worker suite failed after repository edits because @memora/worker loaded @memora/db through package exports. Rebuilding db first fixed the stale dist mismatch.",
      id: "art-worker-test-session",
      projectId: "memora",
      rawTextPath: "artifacts/2026-06-03-worker-test-session.md",
      sourceSpans: [
        {
          id: "turns 18-23",
          label: "turns 18-23",
          text: "After changing DB repositories, run pnpm --filter @memora/db build before pnpm --filter @memora/worker test. The worker package resolves @memora/db from dist-backed exports.",
        },
        {
          id: "turn 27",
          label: "turn 27",
          text: "This is a repeatable build-order lesson, not a product rule.",
        },
      ],
      sourceType: "llm_thread",
      suggestedVisibility: "team",
      teamId: "team-context-engine",
      title: "Worker test session",
      updatedAt: "2026-06-03T08:55:00.000Z",
    },
    {
      createdAt: "2026-06-02T13:50:00.000Z",
      createdBy: "mira.patel",
      excerpt:
        "Approved memory should come from reviewed candidates. Raw artifacts retain provenance and are available for human verification, but agents should not retrieve raw threads by default.",
      id: "art-architecture-review",
      projectId: "memora",
      rawTextPath: "docs/architecture-review-notes.md",
      sourceSpans: [
        {
          id: "notes 4-9",
          label: "notes 4-9",
          text: "Store raw LLM threads as MemoryArtifact. Extract candidates, keep them draft until reviewed, approve only durable memory, then chunk and index.",
        },
      ],
      sourceType: "markdown",
      suggestedVisibility: "org",
      teamId: "team-context-engine",
      title: "Architecture review notes",
      updatedAt: "2026-06-02T15:10:00.000Z",
    },
    {
      createdAt: "2026-06-01T17:45:00.000Z",
      createdBy: "sam.rivera",
      excerpt:
        "Retrieval traces need to explain what was returned and what was omitted. Some signals help debugging but may reveal sensitive scope metadata.",
      id: "art-retrieval-audit-thread",
      projectId: "memora",
      rawTextPath: "artifacts/2026-06-01-retrieval-audit-thread.md",
      sourceSpans: [
        {
          id: "messages 31-36",
          label: "messages 31-36",
          text: "Trace viewers should show query, actor where allowed, team, project, final memory IDs, omitted counts, timestamp, and retrieval path.",
        },
      ],
      sourceType: "llm_thread",
      suggestedVisibility: "team",
      teamId: "team-context-engine",
      title: "Retrieval audit thread",
      updatedAt: "2026-06-01T18:22:00.000Z",
    },
  ],
  approvedMemories: [
    {
      body: "All default retrieval paths must filter to approved memory, enforce team/project visibility, and return a retrieval trace with omitted counts.",
      confidence: "high",
      id: "mem-approved-scope-filtering",
      projectId: "memora",
      sourceArtifactId: "art-architecture-review",
      sourceSpan: "notes 4-9",
      status: "approved",
      summary: "Default retrieval is scoped to approved memory and must be auditable.",
      tags: ["retrieval", "scope", "audit"],
      teamId: "team-context-engine",
      title: "Retrieval must enforce scope and trace results",
      type: "decision",
      updatedAt: "2026-05-28T11:40:00.000Z",
      visibility: "org",
    },
    {
      body: "Do not log 4xx client mistakes to memora issue storage. Capture 5xx server failures with enough context for triage.",
      confidence: "medium",
      id: "mem-approved-logging-hierarchy",
      projectId: "memora",
      sourceArtifactId: "art-retrieval-audit-thread",
      sourceSpan: "messages 12-15",
      status: "approved",
      summary: "Client errors and server errors use different observability paths.",
      tags: ["logging", "observability"],
      teamId: "team-context-engine",
      title: "Keep client errors out of memora issue logs",
      type: "coding_convention",
      updatedAt: "2026-05-30T16:30:00.000Z",
      visibility: "team",
    },
    {
      body: "When a candidate conflicts with approved memory, keep both visible during review and require a reviewer to choose supersession, rejection, or a scoped exception.",
      confidence: "high",
      id: "mem-approved-conflict-review",
      projectId: "memora",
      sourceArtifactId: "art-architecture-review",
      sourceSpan: "notes 16-18",
      status: "approved",
      summary: "Conflicts require explicit review and a recorded resolution path.",
      tags: ["governance", "review"],
      teamId: "team-context-engine",
      title: "Resolve memory conflicts explicitly",
      type: "procedure",
      updatedAt: "2026-06-01T12:05:00.000Z",
      visibility: "org",
    },
  ],
  conflicts: [
    {
      conflictType: "stale_memory",
      explanation:
        "The candidate says worker tests need a DB build first. An older approved convention says filtered tests can be run directly after source edits.",
      id: "conf-worker-build-order",
      memoryAId: "cand-db-build-before-worker-tests",
      memoryBId: "mem-approved-scope-filtering",
      recommendedAction: "Approve as a package-export caveat or supersede the older test convention.",
      severity: "medium",
    },
    {
      conflictType: "ambiguous_guidance",
      explanation:
        "Trace metadata policy names allowed fields but not the roles allowed to inspect dense and rerank signals.",
      id: "conf-trace-metadata",
      memoryAId: "cand-trace-safe-metadata",
      memoryBId: "mem-approved-scope-filtering",
      recommendedAction: "Request changes until role names are confirmed by product/security.",
      severity: "high",
    },
  ],
  skills: [
    {
      approvedAt: "2026-06-03T06:10:00.000Z",
      approvedBy: "hannah.arendt",
      createdAt: "2026-06-03T05:20:00.000Z",
      createdBy: "mira.patel",
      description:
        "Review retrieval changes for scope filtering, rank fusion, conflict handling, and trace completeness.",
      id: "skill-retrieval-review",
      isLatestApproved: true,
      name: "retrieval-review",
      ownerTeamId: "team-context-engine",
      parentSkillId: "skill-retrieval-review",
      projectId: "memora",
      promptTemplate:
        "Inspect retrieval changes for approved-only filtering, team/project scope enforcement, weighted RRF, conflict reporting, and trace output. Lead with correctness and security findings.",
      reviewNotes: "Approved after checking source memories and retrieval scope language.",
      requiredTools: ["grep_search", "read_file", "run_task"],
      sourceMemoryIds: ["mem-approved-scope-filtering", "mem-approved-conflict-review"],
      status: "approved",
      updatedAt: "2026-06-03T05:20:00.000Z",
      version: "0.1.0",
    },
    {
      createdAt: "2026-06-03T09:30:00.000Z",
      createdBy: "alex.chen",
      description: "Validate build order and focused test commands after package export changes.",
      id: "skill-build-validation",
      isLatestApproved: false,
      name: "workspace-build-validation",
      ownerTeamId: "team-context-engine",
      parentSkillId: "skill-build-validation",
      projectId: "memora",
      promptTemplate:
        "When workspace exports change, build affected producer packages before running consumers. Report commands, failures, and pre-existing lint noise separately.",
      requiredTools: ["run_task", "get_task_output"],
      sourceMemoryIds: ["cand-db-build-before-worker-tests"],
      status: "draft",
      updatedAt: "2026-06-03T09:30:00.000Z",
      version: "0.1.0",
    },
  ],
  searchResults: [
    {
      confidence: "high",
      denseRank: 2,
      excerpt:
        "Default retrieval paths must filter to approved memory, enforce team/project visibility, and return a retrieval trace with omitted counts.",
      lexicalRank: 1,
      memoryId: "mem-approved-scope-filtering",
      rerankScore: 0.91,
      rrfScore: 0.0348,
      sourceArtifactId: "art-architecture-review",
      sourceSpan: "notes 4-9",
      status: "approved",
      title: "Retrieval must enforce scope and trace results",
      type: "decision",
      updatedAt: "2026-05-28T11:40:00.000Z",
      visibility: "org",
    },
    {
      confidence: "high",
      denseRank: 1,
      excerpt:
        "When a candidate conflicts with approved memory, keep both visible during review and require a reviewer to choose a resolution path.",
      lexicalRank: 3,
      memoryId: "mem-approved-conflict-review",
      rerankScore: 0.86,
      rrfScore: 0.0321,
      sourceArtifactId: "art-architecture-review",
      sourceSpan: "notes 16-18",
      status: "approved",
      title: "Resolve memory conflicts explicitly",
      type: "procedure",
      updatedAt: "2026-06-01T12:05:00.000Z",
      visibility: "org",
    },
    {
      confidence: "medium",
      denseRank: 4,
      excerpt: "Client errors and server errors use different observability paths.",
      lexicalRank: 6,
      memoryId: "mem-approved-logging-hierarchy",
      rerankScore: 0.63,
      rrfScore: 0.0252,
      sourceArtifactId: "art-retrieval-audit-thread",
      sourceSpan: "messages 12-15",
      status: "approved",
      title: "Keep client errors out of memora issue logs",
      type: "coding_convention",
      updatedAt: "2026-05-30T16:30:00.000Z",
      visibility: "team",
    },
  ],
  traces: [
    {
      callerUserId: "hannah.arendt",
      createdAt: "2026-06-03T10:21:00.000Z",
      denseResultIds: [
        "mem-approved-conflict-review",
        "mem-approved-scope-filtering",
        "mem-approved-logging-hierarchy",
      ],
      finalMemoryIds: ["mem-approved-scope-filtering", "mem-approved-conflict-review"],
      fusedResultIds: [
        "mem-approved-scope-filtering",
        "mem-approved-conflict-review",
        "mem-approved-logging-hierarchy",
      ],
      id: "trace-review-scope",
      lexicalResultIds: ["mem-approved-scope-filtering", "mem-approved-conflict-review"],
      omitted: {
        duplicate: 1,
        lowScore: 8,
        stale: 2,
        unauthorized: 3,
      },
      projectIds: ["memora"],
      query: "How do we review retrieval scope changes?",
      teamId: "team-context-engine",
    },
    {
      callerUserId: "alex.chen",
      createdAt: "2026-06-03T09:44:00.000Z",
      denseResultIds: ["mem-approved-logging-hierarchy"],
      finalMemoryIds: ["mem-approved-logging-hierarchy"],
      fusedResultIds: ["mem-approved-logging-hierarchy"],
      id: "trace-logging-errors",
      lexicalResultIds: ["mem-approved-logging-hierarchy"],
      omitted: {
        duplicate: 0,
        lowScore: 4,
        stale: 0,
        unauthorized: 1,
      },
      projectIds: ["memora"],
      query: "Should 4xx errors be logged to memora?",
      teamId: "team-context-engine",
    },
  ],
  auditEvents: [
    {
      action: "memory_candidate_created",
      actorUserId: "alex.chen",
      createdAt: "2026-06-03T09:26:00.000Z",
      id: "audit-candidate-created-db-build",
      metadata: { confidence: "high", visibility: "team" },
      projectId: "memora",
      targetId: "cand-db-build-before-worker-tests",
      targetType: "memory",
      teamId: "team-context-engine",
    },
    {
      action: "retrieval_trace_created",
      actorUserId: "hannah.arendt",
      createdAt: "2026-06-03T10:21:00.000Z",
      id: "audit-trace-review-scope",
      metadata: { finalMemoryCount: 2, unauthorizedOmitted: 3 },
      projectId: "memora",
      targetId: "trace-review-scope",
      targetType: "retrieval_trace",
      teamId: "team-context-engine",
    },
    {
      action: "skill_candidate_created",
      actorUserId: "mira.patel",
      createdAt: "2026-06-03T05:20:00.000Z",
      id: "audit-skill-created-retrieval",
      metadata: { sourceMemories: 2 },
      projectId: "memora",
      targetId: "skill-retrieval-review",
      targetType: "skill",
      teamId: "team-context-engine",
    },
  ],
  jobs: [
    {
      attempts: 0,
      createdBy: "alex.chen",
      id: "job-extract-worker-session",
      maxAttempts: 3,
      projectId: "memora",
      queuedAt: "2026-06-03T09:28:00.000Z",
      sourceArtifactId: "art-worker-test-session",
      status: "queued",
      teamId: "team-context-engine",
      type: "memory_candidate_extraction",
    },
    {
      attempts: 1,
      createdBy: "mira.patel",
      finishedAt: "2026-06-03T09:18:00.000Z",
      id: "job-chunk-scope-filtering",
      maxAttempts: 3,
      memoryId: "mem-approved-scope-filtering",
      projectId: "memora",
      queuedAt: "2026-06-03T09:16:00.000Z",
      startedAt: "2026-06-03T09:17:00.000Z",
      status: "succeeded",
      teamId: "team-context-engine",
      type: "memory_chunking",
    },
    {
      attempts: 2,
      createdBy: "sam.rivera",
      errorMessage: "Vector repository unavailable in this demo fixture.",
      finishedAt: "2026-06-03T09:07:00.000Z",
      id: "job-vector-logging-hierarchy",
      maxAttempts: 3,
      memoryId: "mem-approved-logging-hierarchy",
      projectId: "memora",
      queuedAt: "2026-06-03T09:02:00.000Z",
      startedAt: "2026-06-03T09:06:00.000Z",
      status: "failed",
      teamId: "team-context-engine",
      type: "vector_indexing",
    },
  ],
};
