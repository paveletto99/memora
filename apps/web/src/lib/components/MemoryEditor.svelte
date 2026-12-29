<script lang="ts">
import { confidenceTone, memoryTypeLabel, statusTone } from "$lib/format";
import type {
  EditorDraft,
  MemoryArtifact,
  MemoryConfidence,
  MemoryType,
  MemoryVisibility,
  ReviewCandidate,
} from "$lib/mvp-data";
import { Check, FileText, RotateCcw, Save, X } from "lucide-svelte";
import Pill from "./Pill.svelte";

type Props = {
  artifacts: Array<MemoryArtifact>;
  draft: EditorDraft;
  sourceCandidate: ReviewCandidate;
  onUpdate: (patch: Partial<EditorDraft>) => void;
  onReset: () => void;
  onOpenArtifact: (artifactId: string) => void;
};

const memoryTypes: Array<MemoryType> = [
  "decision",
  "procedure",
  "project_fact",
  "coding_convention",
  "failure_lesson",
  "prompt_pattern",
  "skill_candidate",
  "open_question",
];
const visibilities: Array<MemoryVisibility> = ["private", "team", "org"];
const confidences: Array<MemoryConfidence> = ["low", "medium", "high"];

let { artifacts, draft, onOpenArtifact, onReset, onUpdate, sourceCandidate }: Props = $props();

const sourceArtifact = $derived(artifacts.find((artifact) => artifact.id === sourceCandidate.sourceArtifactId));

function inputValue(event: Event): string {
  return (event.currentTarget as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement).value;
}
</script>

<form class="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]" method="POST" action="?/saveCandidate">
  <input type="hidden" name="candidateId" value={draft.candidateId} />
  <section class="oxide-panel min-w-0">
    <div class="flex flex-wrap items-center justify-between gap-3 border-b border-oxide-border px-4 py-3">
      <div>
        <div class="font-mono text-xs uppercase text-oxide-muted">draft memory candidate</div>
        <h2 class="mt-2 text-2xl font-medium text-oxide-text">{draft.title}</h2>
      </div>
      <div class="flex flex-wrap gap-2">
        <Pill tone={statusTone(sourceCandidate.status)}>{sourceCandidate.status}</Pill>
        <Pill tone={confidenceTone(draft.confidence)}>{draft.confidence}</Pill>
      </div>
    </div>

    <div class="grid gap-4 p-4 lg:grid-cols-2">
      <label class="lg:col-span-2">
        <span class="oxide-label mb-2">title</span>
        <input
          class="oxide-field"
          name="title"
          value={draft.title}
          oninput={(event) => onUpdate({ title: inputValue(event) })}
        />
      </label>

      <label>
        <span class="oxide-label mb-2">type</span>
        <select
          class="oxide-field"
          name="type"
          value={draft.type}
          onchange={(event) => onUpdate({ type: inputValue(event) as MemoryType })}
        >
          {#each memoryTypes as type (type)}
            <option value={type}>{memoryTypeLabel(type)}</option>
          {/each}
        </select>
      </label>

      <label>
        <span class="oxide-label mb-2">visibility</span>
        <select
          class="oxide-field"
          name="visibility"
          value={draft.visibility}
          onchange={(event) => onUpdate({ visibility: inputValue(event) as MemoryVisibility })}
        >
          {#each visibilities as visibility (visibility)}
            <option value={visibility}>{visibility}</option>
          {/each}
        </select>
      </label>

      <label>
        <span class="oxide-label mb-2">confidence</span>
        <select
          class="oxide-field"
          name="confidence"
          value={draft.confidence}
          onchange={(event) => onUpdate({ confidence: inputValue(event) as MemoryConfidence })}
        >
          {#each confidences as confidence (confidence)}
            <option value={confidence}>{confidence}</option>
          {/each}
        </select>
      </label>

      <label>
        <span class="oxide-label mb-2">source span</span>
        <input class="oxide-field" readonly value={sourceCandidate.sourceSpan} />
      </label>

      <label class="lg:col-span-2">
        <span class="oxide-label mb-2">summary</span>
        <textarea
          class="oxide-field min-h-24"
          name="summary"
          oninput={(event) => onUpdate({ summary: inputValue(event) })}
          >{draft.summary}</textarea>
      </label>

      <label class="lg:col-span-2">
        <span class="oxide-label mb-2">body</span>
        <textarea class="oxide-field min-h-44" name="body" oninput={(event) => onUpdate({ body: inputValue(event) })}>{
          draft.body
        }</textarea>
      </label>

      <label class="lg:col-span-2">
        <span class="oxide-label mb-2">reviewer notes</span>
        <textarea
          class="oxide-field min-h-24"
          name="reviewerNotes"
          oninput={(event) => onUpdate({ reviewerNotes: inputValue(event) })}
          >{draft.reviewerNotes}</textarea>
      </label>
    </div>
  </section>

  <aside class="space-y-4">
    <section class="oxide-panel p-4">
      <div class="mb-3 font-mono text-xs uppercase text-oxide-muted">source artifact</div>
      {#if sourceArtifact}
        <h3 class="text-lg font-medium text-oxide-text">{sourceArtifact.title}</h3>
        <p class="mt-2 text-sm leading-6 text-oxide-muted">{sourceArtifact.excerpt}</p>
        <button class="oxide-button mt-4 w-full" type="button" onclick={() => onOpenArtifact(sourceArtifact.id)}>
          <FileText class="size-4" /> Open artifact
        </button>
      {/if}
    </section>

    <section class="oxide-panel p-4">
      <div class="mb-3 font-mono text-xs uppercase text-oxide-muted">approval checks</div>
      <div class="space-y-2 text-sm text-oxide-muted">
        <div class="flex items-center gap-2"><Check class="size-4 text-oxide-green" /> provenance visible</div>
        <div class="flex items-center gap-2"><Check class="size-4 text-oxide-green" /> visibility selected</div>
        <div class="flex items-center gap-2"><Check class="size-4 text-oxide-green" /> confidence selected</div>
        <div class="flex items-center gap-2">
          <X class="size-4 text-oxide-amber" /> conflict resolution pending when flagged
        </div>
      </div>
    </section>

    <section class="oxide-panel p-4">
      <div class="mb-3 font-mono text-xs uppercase text-oxide-muted">actions</div>
      <div class="grid gap-2">
        <button class="oxide-button" type="submit"><Save class="size-4" /> Save draft</button>
        <button class="oxide-button oxide-button-primary" type="submit" formaction="?/approveMemory">
          <Check class="size-4" /> Approve candidate
        </button>
        <button class="oxide-button" type="button"><X class="size-4" /> Request changes</button>
        <button class="oxide-button oxide-button-quiet" type="button" onclick={onReset}>
          <RotateCcw class="size-4" /> Reset edits
        </button>
      </div>
    </section>
  </aside>
</form>
