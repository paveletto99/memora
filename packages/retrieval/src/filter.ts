import { ValidationError } from "@memora/core/domain";
import type {
  ContextPacket,
  HydratedRetrievalCandidate,
  RetrievalCandidateFilter,
  RetrievalCandidateFilterInput,
  RetrievalCandidateFilterResult,
} from "./types.js";

export type RetrievalCandidateFilterOptions = {
  getSupersededMemoryIds?: (input: RetrievalCandidateFilterInput) => Promise<ReadonlySet<string>> | ReadonlySet<string>;
  now?: () => Date;
};

export function createRetrievalCandidateFilter(
  options: RetrievalCandidateFilterOptions = {},
): RetrievalCandidateFilter {
  return {
    async filterCandidates(
      candidates: ReadonlyArray<HydratedRetrievalCandidate>,
      input: RetrievalCandidateFilterInput,
    ): Promise<RetrievalCandidateFilterResult> {
      return filterRetrievalCandidates(candidates, input, options);
    },
  };
}

export async function filterRetrievalCandidates(
  candidates: ReadonlyArray<HydratedRetrievalCandidate>,
  input: RetrievalCandidateFilterInput,
  options: RetrievalCandidateFilterOptions = {},
): Promise<RetrievalCandidateFilterResult> {
  const currentTime = options.now?.() ?? new Date();
  const updatedAfter = parseOptionalTimestamp(input.updatedAfter, "updatedAfter");
  const supersededMemoryIds = (await options.getSupersededMemoryIds?.(input)) ?? new Set<string>();
  const omitted: ContextPacket["omitted"] = {
    duplicate: 0,
    lowScore: 0,
    stale: 0,
    unauthorized: 0,
  };
  const filtered: Array<HydratedRetrievalCandidate> = [];

  for (const candidate of candidates) {
    const memory = candidate.memory;

    if (!isMemoryVisibleToScope(memory, input.scope)) {
      omitted.unauthorized += 1;
      continue;
    }

    if (input.memoryTypes && input.memoryTypes.length > 0 && !input.memoryTypes.includes(memory.type)) {
      omitted.lowScore += 1;
      continue;
    }

    if (memory.status === "draft" || memory.status === "rejected") {
      omitted.unauthorized += 1;
      continue;
    }

    if (memory.status === "deprecated" && input.includeDeprecated !== true) {
      omitted.stale += 1;
      continue;
    }

    if (isMemoryExpired(memory.expiresAt, currentTime) || supersededMemoryIds.has(memory.id)) {
      omitted.stale += 1;
      continue;
    }

    if (updatedAfter && isBeforeTimestamp(memory.updatedAt, updatedAfter)) {
      omitted.stale += 1;
      continue;
    }

    filtered.push(candidate);
  }

  return {
    candidates: filtered,
    omitted,
  };
}

function isMemoryVisibleToScope(
  memory: HydratedRetrievalCandidate["memory"],
  scope: RetrievalCandidateFilterInput["scope"],
): boolean {
  if (scope.teamId !== memory.teamId) {
    return false;
  }

  if (
    memory.projectId &&
    scope.projectIds &&
    scope.projectIds.length > 0 &&
    !scope.projectIds.includes(memory.projectId)
  ) {
    return false;
  }

  if (memory.visibility === "private" && memory.createdBy !== scope.userId) {
    return false;
  }

  return true;
}

function isMemoryExpired(expiresAt: string | undefined, currentTime: Date): boolean {
  if (!expiresAt) {
    return false;
  }

  const parsedExpiresAt = new Date(expiresAt);

  return !Number.isNaN(parsedExpiresAt.valueOf()) && parsedExpiresAt <= currentTime;
}

function isBeforeTimestamp(value: string, threshold: Date): boolean {
  const candidateDate = new Date(value);

  return !Number.isNaN(candidateDate.valueOf()) && candidateDate < threshold;
}

function parseOptionalTimestamp(value: string | undefined, fieldName: string): Date | undefined {
  if (!value) {
    return undefined;
  }

  const parsedDate = new Date(value);
  if (Number.isNaN(parsedDate.valueOf())) {
    throw new ValidationError({ message: `${fieldName} must be a valid ISO timestamp.` });
  }

  return parsedDate;
}
