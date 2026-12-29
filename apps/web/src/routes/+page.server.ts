import { WebConfig } from "$lib/server/config";
import { executeGraphqlMutation } from "$lib/server/graphql-client";
import type { GraphqlVariables } from "$lib/server/graphql-client";
import { toReviewActionResult } from "$lib/server/review-actions";
import type { ReviewActionError } from "$lib/server/review-actions";
import { webRuntime } from "$lib/server/runtime";
import { loadWorkbench } from "$lib/server/workbench";
import { ValidationError } from "@memora/core/domain";
import { Effect, Predicate } from "effect";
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

const REVIEW_ACTION_COMPLETED = "Review action completed.";

export const load: PageServerLoad = async ({ fetch }) => ({
  mvp: await webRuntime.runPromise(loadWorkbench(fetch)),
});

export const actions: Actions = {
  approveMemory: async ({ fetch, request }) => {
    const formData = await request.formData();
    const candidateId = requiredFormString(formData, "candidateId");
    const approve = executeGraphqlMutation(fetch, APPROVE_MEMORY_MUTATION, {
      id: candidateId,
      reviewNotes: optionalFormString(formData, "reviewerNotes"),
    });

    return runAction(
      hasEditableCandidateFields(formData)
        ? Effect.andThen(updateCandidate(fetch, formData, candidateId), approve)
        : approve,
      REVIEW_ACTION_COMPLETED,
    );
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
    const sourceArtifactId = requiredFormString(formData, "artifactId");

    return runAction(
      Effect.flatMap(WebConfig, ({ teamId }) =>
        executeGraphqlMutation(fetch, ENQUEUE_EXTRACTION_MUTATION, { input: { sourceArtifactId, teamId } }),
      ),
      REVIEW_ACTION_COMPLETED,
    );
  },
  enqueueIndexing: async ({ fetch, request }) => {
    const formData = await request.formData();
    const memoryId = requiredFormString(formData, "memoryId");

    return runAction(
      Effect.flatMap(WebConfig, ({ teamId }) =>
        executeGraphqlMutation(fetch, ENQUEUE_INDEXING_MUTATION, {
          input: { includeVectorIndexing: false, memoryId, teamId },
        }),
      ),
      REVIEW_ACTION_COMPLETED,
    );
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

    return runAction(updateCandidate(fetch, formData, candidateId), "Draft candidate saved.");
  },
};

// Form actions run their effects here, so every action reports failures the same way.
function runAction(effect: Effect.Effect<unknown, ReviewActionError, WebConfig>, message: string) {
  return webRuntime.runPromise(toReviewActionResult(effect, message));
}

function mutate(fetcher: typeof fetch, query: string, variables: GraphqlVariables) {
  return runAction(executeGraphqlMutation(fetcher, query, variables), REVIEW_ACTION_COMPLETED);
}

// Missing candidate fields are reported on the page (400), unlike a missing id, which is a 500.
function updateCandidate(fetcher: typeof fetch, formData: FormData, candidateId: string) {
  return Effect.try({
    catch: (error) =>
      new ValidationError({ message: Predicate.isError(error) ? error.message : "Candidate update failed." }),
    try: () => ({
      body: requiredFormString(formData, "body"),
      confidence: requiredFormString(formData, "confidence"),
      id: candidateId,
      reviewNotes: optionalFormString(formData, "reviewerNotes"),
      summary: requiredFormString(formData, "summary"),
      title: requiredFormString(formData, "title"),
      type: requiredFormString(formData, "type"),
      visibility: requiredFormString(formData, "visibility"),
    }),
  }).pipe(Effect.flatMap((input) => executeGraphqlMutation(fetcher, UPDATE_MEMORY_CANDIDATE_MUTATION, { input })));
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

function requiredFormString(formData: FormData, fieldName: string): string {
  const value = optionalFormString(formData, fieldName);

  if (!value) {
    throw new Error(`${fieldName} is required.`);
  }

  return value;
}
