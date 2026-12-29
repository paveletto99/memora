<script lang="ts">
import { formatDate, memoryTypeLabel, statusTone } from "$lib/format";
import type { ApprovedMemory, MemoryArtifact, ReviewCandidate } from "$lib/mvp-data";
import { CheckCircle2, FileText, Layers3, Link2, Play, ScrollText } from "lucide-svelte";
import Pill from "./Pill.svelte";

type Props = {
  artifacts: Array<MemoryArtifact>;
  candidates: Array<ReviewCandidate>;
  memories: Array<ApprovedMemory>;
  selectedArtifact: MemoryArtifact;
  onSelectArtifact: (artifactId: string) => void;
  onOpenCandidate: (candidateId: string) => void;
};

let { artifacts, candidates, memories, onOpenCandidate, onSelectArtifact, selectedArtifact }: Props = $props();

const linkedCandidates = $derived(candidates.filter((candidate) => candidate.sourceArtifactId === selectedArtifact.id));
const linkedMemories = $derived(memories.filter((memory) => memory.sourceArtifactId === selectedArtifact.id));
</script>

<div class="grid gap-4 xl:grid-cols-[320px_minmax(0,1fr)]">
  <aside class="oxide-panel h-fit">
    <div class="border-b border-oxide-border px-4 py-3 font-mono text-xs uppercase text-oxide-muted">artifacts</div>
    <div class="divide-y divide-oxide-border">
      {#each artifacts as artifact (artifact.id)}
        <button
          class={`block w-full px-4 py-3 text-left ${
            artifact.id === selectedArtifact.id ? "bg-oxide-active text-oxide-green" : "hover:bg-oxide-raised"
          }`}
          type="button"
          onclick={() => onSelectArtifact(artifact.id)}
        >
          <span class="block text-sm font-medium">{artifact.title}</span>
          <span class="mt-1 block font-mono text-xs uppercase text-oxide-muted">{artifact.sourceType}</span>
        </button>
      {/each}
    </div>
  </aside>

  <section class="grid gap-4 2xl:grid-cols-[minmax(0,1fr)_360px]">
    <div class="oxide-panel min-w-0">
      <div class="border-b border-oxide-border px-4 py-3">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="flex flex-wrap items-center gap-2">
            <Pill tone="warning">raw source artifact</Pill>
            <Pill>{selectedArtifact.suggestedVisibility}</Pill>
          </div>
          <form method="POST" action="?/enqueueExtraction">
            <input type="hidden" name="artifactId" value={selectedArtifact.id} />
            <button class="oxide-button oxide-button-primary" type="submit">
              <Play class="size-4" /> Queue extraction
            </button>
          </form>
        </div>
        <h2 class="mt-3 flex items-center gap-2 text-2xl font-medium text-oxide-text">
          <FileText class="size-6 text-oxide-green" /> {selectedArtifact.title}
        </h2>
      </div>

      <div class="grid gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div>
          <div class="oxide-label mb-2">source excerpt</div>
          <p class="border border-oxide-border bg-oxide-black p-4 text-sm leading-6 text-oxide-text">
            {selectedArtifact.excerpt}
          </p>

          <div class="mt-4 space-y-3">
            {#each selectedArtifact.sourceSpans as span (span.id)}
              <article class="border border-oxide-border bg-oxide-shell p-4">
                <div class="mb-2 font-mono text-xs uppercase text-oxide-green">{span.label}</div>
                <p class="text-sm leading-6 text-oxide-muted">{span.text}</p>
              </article>
            {/each}
          </div>
        </div>

        <dl class="h-fit border border-oxide-border bg-oxide-shell p-4 text-sm">
          <div class="mb-3 flex items-center gap-2 font-mono text-xs uppercase text-oxide-muted">
            <ScrollText class="size-4" /> provenance
          </div>
          <div class="grid grid-cols-[92px_1fr] gap-y-2">
            <dt class="text-oxide-muted">path</dt>
            <dd class="break-all font-mono text-xs">{selectedArtifact.rawTextPath}</dd>
            <dt class="text-oxide-muted">created</dt>
            <dd>{formatDate(selectedArtifact.createdAt)}</dd>
            <dt class="text-oxide-muted">updated</dt>
            <dd>{formatDate(selectedArtifact.updatedAt)}</dd>
            <dt class="text-oxide-muted">creator</dt>
            <dd>{selectedArtifact.createdBy}</dd>
            <dt class="text-oxide-muted">team</dt>
            <dd>{selectedArtifact.teamId}</dd>
          </div>
        </dl>
      </div>
    </div>

    <aside class="space-y-4">
      <section class="oxide-panel">
        <div class="border-b border-oxide-border px-4 py-3 font-mono text-xs uppercase text-oxide-muted">
          draft candidates
        </div>
        <div class="divide-y divide-oxide-border">
          {#each linkedCandidates as candidate (candidate.id)}
            <button
              class="block w-full px-4 py-3 text-left hover:bg-oxide-raised"
              type="button"
              onclick={() => onOpenCandidate(candidate.id)}
            >
              <span class="block text-sm text-oxide-text">{candidate.title}</span>
              <span class="mt-2 flex gap-2">
                <Pill tone={statusTone(candidate.status)}>{candidate.status}</Pill><Pill>
                  {memoryTypeLabel(candidate.type)}
                </Pill>
              </span>
            </button>
          {:else}
            <div class="px-4 py-5 text-sm text-oxide-muted">No draft candidates extracted.</div>
          {/each}
        </div>
      </section>

      <section class="oxide-panel">
        <div class="border-b border-oxide-border px-4 py-3 font-mono text-xs uppercase text-oxide-muted">
          approved memory
        </div>
        <div class="divide-y divide-oxide-border">
          {#each linkedMemories as memory (memory.id)}
            <article class="px-4 py-3">
              <div class="flex items-start gap-2 text-sm text-oxide-text">
                <CheckCircle2 class="mt-0.5 size-4 text-oxide-green" /> {memory.title}
              </div>
              <p class="mt-2 text-xs leading-5 text-oxide-muted">{memory.summary}</p>
              <form class="mt-3" method="POST" action="?/enqueueIndexing">
                <input type="hidden" name="memoryId" value={memory.id} />
                <button class="oxide-button oxide-button-quiet" type="submit">
                  <Play class="size-4" /> Queue indexing
                </button>
              </form>
            </article>
          {:else}
            <div class="px-4 py-5 text-sm text-oxide-muted">No approved memory linked.</div>
          {/each}
        </div>
      </section>

      <section class="oxide-panel p-4">
        <div class="mb-3 flex items-center gap-2 font-mono text-xs uppercase text-oxide-muted">
          <Layers3 class="size-4" /> lifecycle
        </div>
        <div class="grid gap-2 text-sm">
          <div class="flex items-center gap-2 text-oxide-amber"><Link2 class="size-4" /> raw artifact</div>
          <div class="flex items-center gap-2 text-oxide-blue"><Link2 class="size-4" /> draft candidate</div>
          <div class="flex items-center gap-2 text-oxide-green"><Link2 class="size-4" /> approved memory</div>
        </div>
      </section>
    </aside>
  </section>
</div>
