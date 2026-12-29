<script lang="ts">
import { confidenceTone, formatDate, memoryTypeLabel, riskTone, statusTone } from "$lib/format";
import type { MemoryConflict, ReviewCandidate } from "$lib/mvp-data";
import { AlertTriangle, Check, ExternalLink, FileText, MoreVertical, Pencil, X } from "lucide-svelte";
import Pill from "./Pill.svelte";

type Props = {
  candidates: Array<ReviewCandidate>;
  conflicts: Array<MemoryConflict>;
  selectedCandidate: ReviewCandidate;
  onSelectCandidate: (candidateId: string) => void;
  onOpenArtifact: (artifactId: string) => void;
  onOpenEditor: (candidateId: string) => void;
  onOpenConflict: (conflictId: string) => void;
};

let {
  candidates,
  conflicts,
  onOpenArtifact,
  onOpenConflict,
  onOpenEditor,
  onSelectCandidate,
  selectedCandidate,
}: Props = $props();

const selectedConflict = $derived(
  conflicts.find((conflict) => selectedCandidate.possibleConflictIds.includes(conflict.id)),
);
</script>

<div class="grid gap-4 xl:grid-cols-[minmax(0,1fr)_390px]">
  <section class="min-w-0">
    <div class="mb-3 flex items-center justify-between">
      <div class="font-mono text-xs uppercase text-oxide-muted">human review queue</div>
      <form method="POST" action="?/approveMemory">
        <input type="hidden" name="candidateId" value={selectedCandidate.id} />
        <input type="hidden" name="reviewerNotes" value={selectedCandidate.reviewerNotes} />
        <button class="oxide-button oxide-button-primary" type="submit">
          <Check class="size-4" /> Approve selected
        </button>
      </form>
    </div>

    <div class="overflow-x-auto">
      <table class="oxide-table min-w-[980px]">
        <thead>
          <tr>
            <th>candidate</th>
            <th>type</th>
            <th>risk</th>
            <th>source</th>
            <th>updated</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {#each candidates as candidate (candidate.id)}
            <tr class={selectedCandidate.id === candidate.id ? "bg-oxide-active/35" : "hover:bg-oxide-raised/60"}>
              <td class="max-w-[320px]">
                <button
                  class="text-left text-oxide-text underline-offset-4 hover:underline"
                  type="button"
                  onclick={() => onSelectCandidate(candidate.id)}
                >
                  {candidate.title}
                </button>
                <div class="mt-1 line-clamp-2 text-xs text-oxide-muted">{candidate.summary}</div>
              </td>
              <td><Pill tone="violet">{memoryTypeLabel(candidate.type)}</Pill></td>
              <td>
                <div class="flex flex-wrap gap-1">
                  {#if candidate.riskFlags.length === 0}
                    <Pill>clear</Pill>
                  {:else}
                    {#each candidate.riskFlags as flag (flag.label)}
                      <Pill tone={riskTone(flag.level)}>{flag.label}</Pill>
                    {/each}
                  {/if}
                </div>
              </td>
              <td>
                <button
                  class="inline-flex items-center gap-2 text-sm text-oxide-blue underline-offset-4 hover:underline"
                  type="button"
                  onclick={() => onOpenArtifact(candidate.sourceArtifactId)}
                >
                  <FileText class="size-4" /> {candidate.sourceSpan}
                </button>
              </td>
              <td class="font-mono text-xs text-oxide-muted">{formatDate(candidate.updatedAt)}</td>
              <td>
                <button class="oxide-button-quiet oxide-button" type="button" aria-label="Candidate actions">
                  <MoreVertical class="size-4" />
                </button>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </section>

  <aside class="oxide-panel min-w-0">
    <div class="border-b border-oxide-border px-4 py-3">
      <div class="font-mono text-xs uppercase text-oxide-muted">selected draft</div>
      <h2 class="mt-2 text-xl font-medium text-oxide-text">{selectedCandidate.title}</h2>
    </div>
    <div class="space-y-5 p-4">
      <div class="flex flex-wrap gap-2">
        <Pill tone={statusTone(selectedCandidate.status)}>{selectedCandidate.status}</Pill>
        <Pill tone={confidenceTone(selectedCandidate.confidence)}>{selectedCandidate.confidence}</Pill>
        <Pill>{selectedCandidate.visibility}</Pill>
      </div>

      <div>
        <div class="oxide-label mb-2">summary</div>
        <p class="text-sm leading-6 text-oxide-text">{selectedCandidate.summary}</p>
      </div>

      <div>
        <div class="oxide-label mb-2">provenance</div>
        <dl class="grid grid-cols-[110px_1fr] gap-y-2 text-sm">
          <dt class="text-oxide-muted">team</dt>
          <dd>{selectedCandidate.teamId}</dd>
          <dt class="text-oxide-muted">project</dt>
          <dd>{selectedCandidate.projectId}</dd>
          <dt class="text-oxide-muted">artifact</dt>
          <dd>{selectedCandidate.sourceArtifactId}</dd>
          <dt class="text-oxide-muted">span</dt>
          <dd>{selectedCandidate.sourceSpan}</dd>
        </dl>
      </div>

      {#if selectedConflict}
        <button
          class="flex w-full items-start gap-3 border border-oxide-amber/50 bg-oxide-amber-soft p-3 text-left text-sm text-oxide-amber"
          type="button"
          onclick={() => onOpenConflict(selectedConflict.id)}
        >
          <AlertTriangle class="mt-0.5 size-4 shrink-0" />
          <span>{selectedConflict.explanation}</span>
        </button>
      {/if}

      <div>
        <div class="oxide-label mb-2">reviewer notes</div>
        <p class="border border-oxide-border bg-oxide-black p-3 text-sm text-oxide-muted">
          {selectedCandidate.reviewerNotes}
        </p>
      </div>

      <div class="grid gap-2 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
        <form method="POST" action="?/approveMemory">
          <input type="hidden" name="candidateId" value={selectedCandidate.id} />
          <input type="hidden" name="reviewerNotes" value={selectedCandidate.reviewerNotes} />
          <button class="oxide-button oxide-button-primary w-full" type="submit">
            <Check class="size-4" /> Approve
          </button>
        </form>
        <form method="POST" action="?/rejectMemory">
          <input type="hidden" name="candidateId" value={selectedCandidate.id} />
          <input type="hidden" name="reviewerNotes" value={selectedCandidate.reviewerNotes} />
          <button class="oxide-button w-full" type="submit"><X class="size-4" /> Reject</button>
        </form>
        <button class="oxide-button" type="button" onclick={() => onOpenEditor(selectedCandidate.id)}>
          <Pencil class="size-4" /> Edit candidate
        </button>
        <button class="oxide-button" type="button" onclick={() => onOpenArtifact(selectedCandidate.sourceArtifactId)}>
          <ExternalLink class="size-4" /> Open artifact
        </button>
      </div>
    </div>
  </aside>
</div>
