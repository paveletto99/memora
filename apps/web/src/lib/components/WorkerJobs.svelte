<script lang="ts">
import { formatDate } from "$lib/format";
import type { BadgeTone, WorkerJob, WorkerJobStatus, WorkerJobType } from "$lib/mvp-data";
import { AlertTriangle, CheckCircle2, Clock3, ExternalLink, LoaderCircle } from "lucide-svelte";
import Pill from "./Pill.svelte";

type Props = {
  jobs: Array<WorkerJob>;
  onOpenArtifact: (artifactId: string) => void;
};

const statusFilters: Array<WorkerJobStatus | "all"> = ["all", "queued", "running", "succeeded", "failed", "canceled"];
const typeFilters: Array<WorkerJobType | "all"> = [
  "all",
  "artifact_ingestion",
  "memory_candidate_extraction",
  "memory_chunking",
  "embedding_generation",
  "lexical_indexing",
  "vector_indexing",
  "conflict_detection",
  "retrieval_evaluation",
  "skill_candidate_generation",
];

let { jobs, onOpenArtifact }: Props = $props();
let statusFilter = $state<WorkerJobStatus | "all">("all");
let typeFilter = $state<WorkerJobType | "all">("all");

const visibleJobs = $derived(
  jobs.filter((job) => {
    const matchesStatus = statusFilter === "all" || job.status === statusFilter;
    const matchesType = typeFilter === "all" || job.type === typeFilter;

    return matchesStatus && matchesType;
  }),
);

const activeJobs = $derived(jobs.filter((job) => job.status === "queued" || job.status === "running"));
const failedJobs = $derived(jobs.filter((job) => job.status === "failed"));

function jobStatusTone(status: WorkerJobStatus): BadgeTone {
  if (status === "succeeded") {
    return "success";
  }

  if (status === "failed" || status === "canceled") {
    return "danger";
  }

  if (status === "running") {
    return "accent";
  }

  return "warning";
}

function statusIcon(status: WorkerJobStatus): typeof Clock3 {
  if (status === "succeeded") {
    return CheckCircle2;
  }

  if (status === "failed" || status === "canceled") {
    return AlertTriangle;
  }

  if (status === "running") {
    return LoaderCircle;
  }

  return Clock3;
}

function jobTypeLabel(type: WorkerJobType): string {
  return type.replaceAll("_", " ");
}
</script>

<section class="space-y-4">
  <div class="grid gap-3 md:grid-cols-3">
    <div class="oxide-panel p-4">
      <div class="font-mono text-xs uppercase text-oxide-muted">active jobs</div>
      <div class="mt-2 text-3xl text-oxide-green">{activeJobs.length}</div>
      <p class="mt-2 text-sm text-oxide-muted">Queued or running jobs waiting for worker processing.</p>
    </div>
    <div class="oxide-panel p-4">
      <div class="font-mono text-xs uppercase text-oxide-muted">failed jobs</div>
      <div class="mt-2 text-3xl text-oxide-red">{failedJobs.length}</div>
      <p class="mt-2 text-sm text-oxide-muted">
        Inspect errors here, then rerun the worker or enqueue a follow-up job.
      </p>
    </div>
    <form class="oxide-panel p-4" onsubmit={(event) => event.preventDefault()}>
      <div class="font-mono text-xs uppercase text-oxide-muted">filters</div>
      <div class="mt-3 grid gap-3 sm:grid-cols-2 md:grid-cols-1 xl:grid-cols-2">
        <label>
          <span class="oxide-label mb-2">status</span>
          <select class="oxide-field" bind:value={statusFilter}>
            {#each statusFilters as status (status)}
              <option value={status}>{status}</option>
            {/each}
          </select>
        </label>
        <label>
          <span class="oxide-label mb-2">type</span>
          <select class="oxide-field" bind:value={typeFilter}>
            {#each typeFilters as type (type)}
              <option value={type}>{type === "all" ? "all" : jobTypeLabel(type)}</option>
            {/each}
          </select>
        </label>
      </div>
    </form>
  </div>

  <div class="min-w-0 overflow-x-auto">
    <table class="oxide-table min-w-[1120px]">
      <thead>
        <tr>
          <th>job</th>
          <th>status</th>
          <th>target</th>
          <th>attempts</th>
          <th>queued</th>
          <th>started</th>
          <th>finished</th>
          <th>error</th>
        </tr>
      </thead>
      <tbody>
        {#each visibleJobs as job (job.id)}
          {@const StatusIcon = statusIcon(job.status)}
          <tr>
            <td class="max-w-[280px]">
              <div class="font-medium text-oxide-text">{jobTypeLabel(job.type)}</div>
              <div class="mt-1 break-all font-mono text-xs text-oxide-muted">{job.id}</div>
              {#if job.createdBy}
                <div class="mt-2 text-xs text-oxide-muted">queued by {job.createdBy}</div>
              {/if}
            </td>
            <td>
              <span class="inline-flex items-center gap-2">
                <StatusIcon class="size-4" /> <Pill tone={jobStatusTone(job.status)}>{job.status}</Pill>
              </span>
              {#if job.status === "queued"}
                <div class="mt-2 text-xs text-oxide-amber">waiting for worker</div>
              {/if}
            </td>
            <td class="font-mono text-xs text-oxide-muted">
              {#if job.sourceArtifactId}
                <button
                  class="inline-flex items-center gap-2 text-oxide-blue underline-offset-4 hover:underline"
                  type="button"
                  onclick={() => onOpenArtifact(job.sourceArtifactId ?? "")}
                >
                  <ExternalLink class="size-4" /> artifact:{job.sourceArtifactId}
                </button>
              {:else if job.memoryId}
                memory:{job.memoryId}
              {:else}
                project:{job.projectId ?? "unscoped"}
              {/if}
            </td>
            <td class="font-mono text-xs text-oxide-muted">{job.attempts} / {job.maxAttempts}</td>
            <td class="font-mono text-xs text-oxide-muted">{formatDate(job.queuedAt)}</td>
            <td class="font-mono text-xs text-oxide-muted">
              {job.startedAt ? formatDate(job.startedAt) : "not started"}
            </td>
            <td class="font-mono text-xs text-oxide-muted">
              {job.finishedAt ? formatDate(job.finishedAt) : "not finished"}
            </td>
            <td class="max-w-[240px] text-sm text-oxide-muted">{job.errorMessage ?? "-"}</td>
          </tr>
        {:else}
          <tr>
            <td colspan="8" class="text-center text-oxide-muted">No worker jobs match the current filters.</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</section>
