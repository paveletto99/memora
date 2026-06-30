import { env } from "$env/dynamic/private";
import { executeGraphqlMutation, loadGraphqlMvp } from "$lib/graphql-mvp.server";
import { fail } from "@sveltejs/kit";
import type { Actions, PageServerLoad } from "./$types";

const APPROVE_MEMORY_MUTATION = /* GraphQL */ `
  mutation ApproveMemory($id: ID!, $reviewNotes: String) {
    approveMemory(id: $id, reviewNotes: $reviewNotes) {
      id
      status
    }
  }
`;

const REJECT_MEMORY_MUTATION = /* GraphQL */ `
  mutation RejectMemory($id: ID!, $reviewNotes: String) {
    rejectMemory(id: $id, reviewNotes: $reviewNotes) {
      id
      status
    }
  }
`;

const UPDATE_MEMORY_CANDIDATE_MUTATION = /* GraphQL */ `
  mutation UpdateMemoryCandidate($input: UpdateMemoryCandidateInput!) {
    updateMemoryCandidate(input: $input) {
      id
      updatedAt
    }
  }
`;

const RESOLVE_CONFLICT_MUTATION = /* GraphQL */ `
  mutation ResolveConflict($input: UpdateMemoryConflictStatusInput!) {
    resolveMemoryConflict(input: $input) {
      id
      status
    }
  }
`;

const DISMISS_CONFLICT_MUTATION = /* GraphQL */ `
  mutation DismissConflict($input: UpdateMemoryConflictStatusInput!) {
    dismissMemoryConflict(input: $input) {
      id
      status
    }
  }
`;

const APPROVE_SKILL_MUTATION = /* GraphQL */ `
  mutation ApproveSkill($id: ID!, $reviewNotes: String) {
    approveSkill(id: $id, reviewNotes: $reviewNotes) {
      id
      status
    }
  }
`;

const CREATE_SKILL_VERSION_MUTATION = /* GraphQL */ `
  mutation CreateSkillVersion($input: CreateSkillVersionInput!) {
    createSkillVersion(input: $input) {
      id
      status
      version
    }
  }
`;

const DEPRECATE_SKILL_MUTATION = /* GraphQL */ `
  mutation DeprecateSkill($id: ID!, $reviewNotes: String) {
    deprecateSkill(id: $id, reviewNotes: $reviewNotes) {
      id
      status
    }
  }
`;

const REJECT_SKILL_MUTATION = /* GraphQL */ `
  mutation RejectSkill($id: ID!, $reviewNotes: String) {
    rejectSkill(id: $id, reviewNotes: $reviewNotes) {
      id
      status
    }
  }
`;

const ENQUEUE_EXTRACTION_MUTATION = /* GraphQL */ `
  mutation EnqueueExtraction($input: EnqueueMemoryCandidateExtractionJobInput!) {
    enqueueMemoryCandidateExtractionJob(input: $input) {
      id
      status
      type
    }
  }
`;

const ENQUEUE_INDEXING_MUTATION = /* GraphQL */ `
  mutation EnqueueIndexing($input: EnqueueMemoryIndexingJobsInput!) {
    enqueueMemoryIndexingJobs(input: $input) {
      id
      status
      type
    }
  }
`;

export const load: PageServerLoad = async ({ fetch }) => ({
  mvp: await loadGraphqlMvp({
    endpoint: graphqlEndpoint(),
    fetch,
    projectId: projectId(),
    teamId: teamId(),
  }),
});

export const actions: Actions = {
  approveMemory: async ({ fetch, request }) => {
    const formData = await request.formData();
    const candidateId = requiredFormString(formData, "candidateId");
    const reviewNotes = optionalFormString(formData, "reviewerNotes");

    if (hasEditableCandidateFields(formData)) {
      const updateResult = await updateCandidate(fetch, formData, candidateId);

      if (!updateResult.ok) {
        return updateResult.failure;
      }
    }

    return mutate(fetch, APPROVE_MEMORY_MUTATION, {
      id: candidateId,
      reviewNotes,
    });
  },
  approveSkill: async ({ fetch, request }) => {
    const formData = await request.formData();

    return mutate(fetch, APPROVE_SKILL_MUTATION, {
      id: requiredFormString(formData, "skillId"),
      reviewNotes: optionalFormString(formData, "reviewNotes"),
    });
  },
  createSkillVersion: async ({ fetch, request }) => {
    const formData = await request.formData();

    return mutate(fetch, CREATE_SKILL_VERSION_MUTATION, {
      input: {
        baseSkillId: requiredFormString(formData, "skillId"),
      },
    });
  },
  deprecateSkill: async ({ fetch, request }) => {
    const formData = await request.formData();

    return mutate(fetch, DEPRECATE_SKILL_MUTATION, {
      id: requiredFormString(formData, "skillId"),
      reviewNotes: optionalFormString(formData, "reviewNotes"),
    });
  },
  enqueueExtraction: async ({ fetch, request }) => {
    const formData = await request.formData();

    return mutate(fetch, ENQUEUE_EXTRACTION_MUTATION, {
      input: {
        sourceArtifactId: requiredFormString(formData, "artifactId"),
        teamId: teamId(),
      },
    });
  },
  enqueueIndexing: async ({ fetch, request }) => {
    const formData = await request.formData();

    return mutate(fetch, ENQUEUE_INDEXING_MUTATION, {
      input: {
        includeVectorIndexing: false,
        memoryId: requiredFormString(formData, "memoryId"),
        teamId: teamId(),
      },
    });
  },
  dismissConflict: async ({ fetch, request }) => {
    const formData = await request.formData();

    return mutate(fetch, DISMISS_CONFLICT_MUTATION, {
      input: {
        id: requiredFormString(formData, "conflictId"),
        resolutionNotes: optionalFormString(formData, "resolutionNotes"),
      },
    });
  },
  rejectMemory: async ({ fetch, request }) => {
    const formData = await request.formData();

    return mutate(fetch, REJECT_MEMORY_MUTATION, {
      id: requiredFormString(formData, "candidateId"),
      reviewNotes: optionalFormString(formData, "reviewerNotes"),
    });
  },
  rejectSkill: async ({ fetch, request }) => {
    const formData = await request.formData();

    return mutate(fetch, REJECT_SKILL_MUTATION, {
      id: requiredFormString(formData, "skillId"),
      reviewNotes: optionalFormString(formData, "reviewNotes"),
    });
  },
  resolveConflict: async ({ fetch, request }) => {
    const formData = await request.formData();

    return mutate(fetch, RESOLVE_CONFLICT_MUTATION, {
      input: {
        id: requiredFormString(formData, "conflictId"),
        resolutionNotes: optionalFormString(formData, "resolutionNotes"),
      },
    });
  },
  saveCandidate: async ({ fetch, request }) => {
    const formData = await request.formData();
    const candidateId = requiredFormString(formData, "candidateId");
    const updateResult = await updateCandidate(fetch, formData, candidateId);

    if (!updateResult.ok) {
      return updateResult.failure;
    }

    return {
      message: "Draft candidate saved.",
      ok: true,
    };
  },
};

async function mutate(fetcher: typeof fetch, query: string, variables: Record<string, unknown>) {
  try {
    await executeGraphqlMutation(fetcher, graphqlEndpoint(), query, variables);

    return {
      message: "Review action completed.",
      ok: true,
    };
  } catch (error) {
    return fail(400, {
      error: error instanceof Error ? error.message : "Review action failed.",
      ok: false,
    });
  }
}

async function updateCandidate(fetcher: typeof fetch, formData: FormData, candidateId: string) {
  try {
    await executeGraphqlMutation(fetcher, graphqlEndpoint(), UPDATE_MEMORY_CANDIDATE_MUTATION, {
      input: {
        body: requiredFormString(formData, "body"),
        confidence: requiredFormString(formData, "confidence"),
        id: candidateId,
        reviewNotes: optionalFormString(formData, "reviewerNotes"),
        summary: requiredFormString(formData, "summary"),
        title: requiredFormString(formData, "title"),
        type: requiredFormString(formData, "type"),
        visibility: requiredFormString(formData, "visibility"),
      },
    });

    return { ok: true as const };
  } catch (error) {
    return {
      failure: fail(400, {
        error: error instanceof Error ? error.message : "Candidate update failed.",
        ok: false,
      }),
      ok: false as const,
    };
  }
}

function graphqlEndpoint(): string | undefined {
  return env.MEMORA_WEB_GRAPHQL_ENDPOINT ?? env.MEMORA_GRAPHQL_ENDPOINT ?? env.MEMORA_API_GRAPHQL_URL;
}

function hasEditableCandidateFields(formData: FormData): boolean {
  return ["body", "summary", "title", "type", "visibility"].every((field) => formData.has(field));
}

function optionalFormString(formData: FormData, fieldName: string): string | undefined {
  const value = formData.get(fieldName);

  if (typeof value !== "string") {
    return undefined;
  }

  const trimmedValue = value.trim();
  return trimmedValue.length > 0 ? trimmedValue : undefined;
}

function projectId(): string {
  return env.MEMORA_WEB_PROJECT_ID ?? env.MEMORA_PROJECT_ID ?? "memora";
}

function requiredFormString(formData: FormData, fieldName: string): string {
  const value = optionalFormString(formData, fieldName);

  if (!value) {
    throw new Error(`${fieldName} is required.`);
  }

  return value;
}

function teamId(): string {
  return env.MEMORA_WEB_TEAM_ID ?? env.MEMORA_API_TEAM_ID ?? env.MEMORA_TEAM_ID ?? "team-context-engine";
}
