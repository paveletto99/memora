<script lang="ts">
import { AlertTriangle, Check, GitCompareArrows, X } from "lucide-svelte";
import { memoryTypeLabel, riskTone } from "$lib/format";
import type { ApprovedMemory, MemoryConflict, ReviewCandidate } from "$lib/mvp-data";
import Pill from "./Pill.svelte";

type Props = {
  conflicts: MemoryConflict[];
  memories: ApprovedMemory[];
  candidates: ReviewCandidate[];
  selectedConflict: MemoryConflict;
  onSelectConflict: (conflictId: string) => void;
  onOpenCandidate: (candidateId: string) => void;
};

let { candidates, conflicts, memories, onOpenCandidate, onSelectConflict, selectedConflict }: Props = $props();

function recordFor(id: string): ApprovedMemory | ReviewCandidate | undefined {
  return candidates.find((candidate) => candidate.id === id) ?? memories.find((memory) => memory.id === id);
}

const leftRecord = $derived(recordFor(selectedConflict.memoryAId));
const rightRecord = $derived(recordFor(selectedConflict.memoryBId));
</script>

<div class="grid gap-4 xl:grid-cols-[340px_minmax(0,1fr)]">
  <aside class="oxide-panel h-fit">
    <div class="border-b border-oxide-border px-4 py-3 font-mono text-xs uppercase text-oxide-muted">open conflicts</div>
    <div class="divide-y divide-oxide-border">
      {#each conflicts as conflict (conflict.id)}
        <button
          class={`block w-full px-4 py-3 text-left ${
            conflict.id === selectedConflict.id ? "bg-oxide-active text-oxide-green" : "hover:bg-oxide-raised"
          }`}
          type="button"
          onclick={() => onSelectConflict(conflict.id)}
        >
          <span class="flex items-center gap-2 text-sm"><AlertTriangle class="size-4" /> {conflict.conflictType.replaceAll("_", " ")}</span>
          <span class="mt-2 inline-flex"><Pill tone={riskTone(conflict.severity)}>{conflict.severity}</Pill></span>
        </button>
      {/each}
    </div>
  </aside>

  <section class="space-y-4 min-w-0">
    <div class="oxide-panel p-4">
      <div class="mb-3 flex items-center gap-2 font-mono text-xs uppercase text-oxide-muted">
        <GitCompareArrows class="size-4" /> comparison
      </div>
      <p class="text-sm leading-6 text-oxide-text">{selectedConflict.explanation}</p>
      <div class="mt-4 border border-oxide-amber/50 bg-oxide-amber-soft p-3 text-sm text-oxide-amber">
        {selectedConflict.recommendedAction}
      </div>
    </div>

    <div class="grid gap-4 2xl:grid-cols-2">
      {#each [leftRecord, rightRecord] as record, index}
        <article class="oxide-panel min-w-0 p-4">
          {#if record}
            <div class="mb-3 flex flex-wrap items-center gap-2">
              <Pill tone={index === 0 ? "warning" : "success"}>{index === 0 ? "draft / memory a" : "memory b"}</Pill>
              <Pill>{memoryTypeLabel(record.type)}</Pill>
              <Pill>{record.visibility}</Pill>
            </div>
            <h3 class="text-xl font-medium text-oxide-text">{record.title}</h3>
            <p class="mt-2 text-sm leading-6 text-oxide-muted">{record.summary}</p>
            <div class="mt-4 border border-oxide-border bg-oxide-black p-3 text-sm leading-6 text-oxide-text">{record.body}</div>
            {#if "reviewerNotes" in record}
              <button class="oxide-button mt-4" type="button" onclick={() => onOpenCandidate(record.id)}>Open draft</button>
            {/if}
          {:else}
            <p class="text-sm text-oxide-muted">Record is unavailable in this fixture.</p>
          {/if}
        </article>
      {/each}
    </div>

    <div class="grid gap-2 sm:grid-cols-3">
      <button class="oxide-button oxide-button-primary" type="button"><Check class="size-4" /> Mark superseded</button>
      <button class="oxide-button" type="button"><X class="size-4" /> Reject draft</button>
      <button class="oxide-button" type="button">Request changes</button>
    </div>
  </section>
</div>
