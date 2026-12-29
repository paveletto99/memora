import { mvpData } from "$lib/mvp-data";
import type { AuditEvent, MvpData } from "$lib/mvp-data";

type ServerFetch = typeof fetch;

type LoadGraphqlMvpOptions = {
  endpoint?: string;
  fetch: ServerFetch;
  projectId?: string;
  teamId?: string;
};

type GraphqlMemory = {
  body: string;
  confidence?: MvpData["candidates"][number]["confidence"];
  createdAt: string;
  createdBy: string;
  id: string;
  projectId?: string;
  reviewedAt?: string;
  reviewedBy?: string;
  reviewNotes?: string;
  sourceArtifactId?: string;
  sourceSpan?: string;
  status: MvpData["candidates"][number]["status"] | MvpData["approvedMemories"][number]["status"] | "rejected";
  summary: string;
  teamId: string;
  title: string;
  type: MvpData["candidates"][number]["type"];
  updatedAt: string;
  visibility: MvpData["candidates"][number]["visibility"];
};

type GraphqlArtifact = {
  createdAt: string;
  createdBy: string;
  id: string;
  projectId?: string;
  rawTextPath: string;
  sourceType: MvpData["artifacts"][number]["sourceType"];
  suggestedVisibility: MvpData["artifacts"][number]["suggestedVisibility"];
  teamId: string;
  title: string;
  updatedAt: string;
};

type GraphqlConflict = {
  conflictType: MvpData["conflicts"][number]["conflictType"];
  explanation: string;
  id: string;
  memoryAId: string;
  memoryBId: string;
  severity: MvpData["conflicts"][number]["severity"];
  status: "open" | "resolved" | "dismissed";
};

type GraphqlSkill = MvpData["skills"][number] & {
  createdAt: string;
};

type GraphqlTrace = MvpData["traces"][number];
type GraphqlJob = Omit<
  MvpData["jobs"][number],
  "createdBy" | "errorMessage" | "finishedAt" | "memoryId" | "projectId" | "sourceArtifactId" | "startedAt"
> & {
  createdBy?: string | null;
  errorMessage?: string | null;
  finishedAt?: string | null;
  memoryId?: string | null;
  projectId?: string | null;
  sourceArtifactId?: string | null;
  startedAt?: string | null;
};

type GraphqlAuditEvent = Omit<AuditEvent, "metadata"> & {
  metadataJson?: string;
};

type WorkbenchQueryData = {
  approvedMemories: Array<GraphqlMemory>;
  auditEvents: Array<GraphqlAuditEvent>;
  memoryArtifacts: Array<GraphqlArtifact>;
  memoryConflicts: Array<GraphqlConflict>;
  jobRuns: Array<GraphqlJob>;
  reviewQueue: Array<GraphqlMemory>;
  skills: Array<GraphqlSkill>;
  traces: Array<GraphqlTrace>;
};

type GraphqlResponse<T> = {
  data?: T;
  errors?: Array<{ message: string }>;
};

const WEB_MVP_QUERY = /* GraphQL */ `
  query WebMvp($teamId: ID!, $projectId: ID!) {
    reviewQueue: searchMemories(input: { teamId: $teamId, projectId: $projectId, status: draft, limit: 50 }) {
      body
      confidence
      createdAt
      createdBy
      id
      projectId
      reviewNotes
      sourceArtifactId
      sourceSpan
      status
      summary
      teamId
      title
      type
      updatedAt
      visibility
    }
    memoryArtifacts(input: { teamId: $teamId, projectId: $projectId, limit: 50 }) {
      createdAt
      createdBy
      id
      projectId
      rawTextPath
      sourceType
      suggestedVisibility
      teamId
      title
      updatedAt
    }
    approvedMemories: searchMemories(input: { teamId: $teamId, projectId: $projectId, status: approved, limit: 50 }) {
      body
      confidence
      createdAt
      createdBy
      id
      projectId
      sourceArtifactId
      sourceSpan
      status
      summary
      teamId
      title
      type
      updatedAt
      visibility
    }
    memoryConflicts(input: { teamId: $teamId, projectId: $projectId, limit: 50 }) {
      conflictType
      explanation
      id
      memoryAId
      memoryBId
      severity
      status
    }
    jobRuns(input: { teamId: $teamId, projectId: $projectId, limit: 50 }) {
      attempts
      createdBy
      errorMessage
      finishedAt
      id
      maxAttempts
      memoryId
      projectId
      queuedAt
      sourceArtifactId
      startedAt
      status
      teamId
      type
    }
    skills(input: { ownerTeamId: $teamId, projectId: $projectId, limit: 50 }) {
      approvedAt
      approvedBy
      createdAt
      createdBy
      deprecatedAt
      description
      id
      isLatestApproved
      name
      ownerTeamId
      parentSkillId
      projectId
      promptTemplate
      requiredTools
      reviewNotes
      sourceMemoryIds
      status
      supersedesSkillId
      updatedAt
      version
    }
    traces: retrievalTraces(input: { teamId: $teamId, projectId: $projectId, limit: 50 }) {
      callerUserId
      createdAt
      denseResultIds
      finalMemoryIds
      fusedResultIds
      id
      lexicalResultIds
      omitted {
        duplicate
        lowScore
        stale
        unauthorized
      }
      projectIds
      query
      teamId
    }
    auditEvents(input: { teamId: $teamId, projectId: $projectId, limit: 50 }) {
      action
      actorUserId
      createdAt
      id
      metadataJson
      projectId
      targetId
      targetType
      teamId
    }
  }
`;

export async function loadGraphqlMvp(options: LoadGraphqlMvpOptions): Promise<MvpData> {
  if (!options.endpoint) {
    return mvpData;
  }

  try {
    const data = await requestGraphql<WorkbenchQueryData>(options.fetch, options.endpoint, WEB_MVP_QUERY, {
      projectId: options.projectId ?? "memora",
      teamId: options.teamId ?? "team-context-engine",
    });

    return mapWorkbenchData(data);
  } catch {
    return mvpData;
  }
}

export async function executeGraphqlMutation<T>(
  fetcher: ServerFetch,
  endpoint: string | undefined,
  query: string,
  variables: Record<string, unknown>,
): Promise<T> {
  if (!endpoint) {
    throw new Error("MEMORA_WEB_GRAPHQL_ENDPOINT or MEMORA_GRAPHQL_ENDPOINT is not configured.");
  }

  return requestGraphql<T>(fetcher, endpoint, query, variables);
}

function mapWorkbenchData(data: WorkbenchQueryData): MvpData {
  const openConflicts = data.memoryConflicts.filter((conflict) => conflict.status === "open");
  const candidates = data.reviewQueue.map((memory) => ({
    body: memory.body,
    confidence: memory.confidence ?? "medium",
    createdAt: memory.createdAt,
    createdBy: memory.createdBy,
    id: memory.id,
    possibleConflictIds: openConflicts
      .filter((conflict) => conflict.memoryAId === memory.id || conflict.memoryBId === memory.id)
      .map((conflict) => conflict.id),
    projectId: memory.projectId,
    reviewerNotes: memory.reviewNotes ?? "No reviewer notes recorded yet.",
    riskFlags: openConflicts
      .filter((conflict) => conflict.memoryAId === memory.id || conflict.memoryBId === memory.id)
      .map((conflict) => ({ label: conflict.conflictType.replaceAll("_", " "), level: conflict.severity })),
    sourceArtifactId: memory.sourceArtifactId ?? "artifact-unavailable",
    sourceSpan: memory.sourceSpan ?? "source span unavailable",
    status: "draft" as const,
    summary: memory.summary,
    teamId: memory.teamId,
    title: memory.title,
    type: memory.type,
    updatedAt: memory.updatedAt,
    visibility: memory.visibility,
  }));
  const approvedMemories = data.approvedMemories.map((memory) => ({
    body: memory.body,
    confidence: memory.confidence ?? "medium",
    id: memory.id,
    projectId: memory.projectId,
    sourceArtifactId: memory.sourceArtifactId ?? "artifact-unavailable",
    sourceSpan: memory.sourceSpan ?? "source span unavailable",
    status: "approved" as const,
    summary: memory.summary,
    tags: [memory.type, memory.visibility],
    teamId: memory.teamId,
    title: memory.title,
    type: memory.type,
    updatedAt: memory.updatedAt,
    visibility: memory.visibility,
  }));
  const artifacts = data.memoryArtifacts.map((artifact) => {
    const relatedMemories = [...candidates, ...approvedMemories].filter(
      (memory) => memory.sourceArtifactId === artifact.id,
    );

    return {
      createdAt: artifact.createdAt,
      createdBy: artifact.createdBy,
      excerpt: relatedMemories[0]?.summary ?? `Raw source is stored at ${artifact.rawTextPath}.`,
      id: artifact.id,
      projectId: artifact.projectId,
      rawTextPath: artifact.rawTextPath,
      sourceSpans: relatedMemories.map((memory) => ({
        id: memory.sourceSpan,
        label: memory.sourceSpan,
        text: memory.body,
      })),
      sourceType: artifact.sourceType,
      suggestedVisibility: artifact.suggestedVisibility,
      teamId: artifact.teamId,
      title: artifact.title,
      updatedAt: artifact.updatedAt,
    };
  });
  const searchResults = approvedMemories.map((memory, index) => ({
    confidence: memory.confidence,
    denseRank: index + 1,
    excerpt: memory.summary,
    lexicalRank: index + 1,
    memoryId: memory.id,
    rerankScore: Number((0.9 - index * 0.04).toFixed(2)),
    rrfScore: Number((0.035 - index * 0.002).toFixed(4)),
    sourceArtifactId: memory.sourceArtifactId,
    sourceSpan: memory.sourceSpan,
    status: memory.status,
    title: memory.title,
    type: memory.type,
    updatedAt: memory.updatedAt,
    visibility: memory.visibility,
  }));

  return {
    approvedMemories,
    artifacts,
    auditEvents: data.auditEvents.map((event) => ({
      action: event.action,
      actorUserId: event.actorUserId,
      createdAt: event.createdAt,
      id: event.id,
      metadata: parseMetadata(event.metadataJson),
      projectId: event.projectId,
      targetId: event.targetId,
      targetType: event.targetType,
      teamId: event.teamId,
    })),
    candidates,
    conflicts: data.memoryConflicts.map((conflict) => ({
      conflictType: conflict.conflictType,
      explanation: conflict.explanation,
      id: conflict.id,
      memoryAId: conflict.memoryAId,
      memoryBId: conflict.memoryBId,
      recommendedAction: recommendedConflictAction(conflict.status),
      severity: conflict.severity,
    })),
    jobs: data.jobRuns.map((job) => ({
      ...job,
      createdBy: job.createdBy ?? undefined,
      errorMessage: job.errorMessage ?? undefined,
      finishedAt: job.finishedAt ?? undefined,
      memoryId: job.memoryId ?? undefined,
      projectId: job.projectId ?? undefined,
      sourceArtifactId: job.sourceArtifactId ?? undefined,
      startedAt: job.startedAt ?? undefined,
    })),
    searchResults,
    skills: data.skills.map((skill) => ({
      approvedAt: skill.approvedAt,
      approvedBy: skill.approvedBy,
      createdAt: skill.createdAt,
      createdBy: skill.createdBy,
      deprecatedAt: skill.deprecatedAt,
      description: skill.description,
      id: skill.id,
      isLatestApproved: skill.isLatestApproved,
      name: skill.name,
      ownerTeamId: skill.ownerTeamId,
      parentSkillId: skill.parentSkillId,
      projectId: skill.projectId,
      promptTemplate: skill.promptTemplate,
      reviewNotes: skill.reviewNotes,
      requiredTools: skill.requiredTools,
      sourceMemoryIds: skill.sourceMemoryIds,
      status: skill.status,
      supersedesSkillId: skill.supersedesSkillId,
      updatedAt: skill.updatedAt,
      version: skill.version,
    })),
    stats: {
      draftCandidates: candidates.length,
      draftSkills: data.skills.filter((skill) => skill.status === "draft").length,
      openConflicts: openConflicts.length,
      riskyCandidates: candidates.filter((candidate) => candidate.riskFlags.length > 0).length,
      workerJobs: data.jobRuns.filter((job) => job.status === "queued" || job.status === "running").length,
    },
    traces: data.traces,
  };
}

async function requestGraphql<T>(
  fetcher: ServerFetch,
  endpoint: string,
  query: string,
  variables: Record<string, unknown>,
): Promise<T> {
  const response = await fetcher(endpoint, {
    body: JSON.stringify({ query, variables }),
    headers: {
      "content-type": "application/json",
    },
    method: "POST",
  });

  if (!response.ok) {
    throw new Error(`GraphQL request failed with HTTP ${response.status}.`);
  }

  const payload = (await response.json()) as GraphqlResponse<T>;

  if (payload.errors?.length) {
    throw new Error(payload.errors.map((error) => error.message).join("; "));
  }

  if (!payload.data) {
    throw new Error("GraphQL response did not include data.");
  }

  return payload.data;
}

function parseMetadata(value: string | undefined): AuditEvent["metadata"] {
  if (!value) {
    return undefined;
  }

  try {
    const parsed = JSON.parse(value) as Record<string, string | number>;
    return parsed;
  } catch {
    return undefined;
  }
}

function recommendedConflictAction(status: GraphqlConflict["status"]): string {
  if (status === "resolved") {
    return "Resolution has been recorded. Review audit events for the final decision.";
  }

  if (status === "dismissed") {
    return "Conflict was dismissed. Keep both records visible for provenance.";
  }

  return "Compare both records, then choose supersession, rejection, dismissal, or request changes.";
}
