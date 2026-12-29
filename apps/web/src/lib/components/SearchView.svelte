<script lang="ts">
import { confidenceTone, formatDate, memoryTypeLabel, statusTone } from "$lib/format";
import type { MemoryType, SearchResult } from "$lib/mvp-data";
import { ExternalLink, Play, Search } from "lucide-svelte";
import Pill from "./Pill.svelte";

type Props = {
  results: Array<SearchResult>;
  onOpenArtifact: (artifactId: string) => void;
};

const memoryTypes: Array<MemoryType | "all"> = [
  "all",
  "decision",
  "procedure",
  "project_fact",
  "coding_convention",
  "failure_lesson",
  "prompt_pattern",
  "skill_candidate",
  "open_question",
];

let { onOpenArtifact, results }: Props = $props();
let query = $state("retrieval scope");
let typeFilter = $state<MemoryType | "all">("all");

const visibleResults = $derived(
  results.filter((result) => {
    const matchesQuery = `${result.title} ${result.excerpt}`.toLowerCase().includes(query.toLowerCase());
    const matchesType = typeFilter === "all" || result.type === typeFilter;

    return matchesQuery && matchesType;
  }),
);
</script>

<section class="grid gap-4 xl:grid-cols-[360px_minmax(0,1fr)]">
  <form class="oxide-panel h-fit p-4" onsubmit={(event) => event.preventDefault()}>
    <div class="mb-4 flex items-center gap-2 font-mono text-xs uppercase text-oxide-muted">
      <Search class="size-4" /> scope filters
    </div>
    <div class="space-y-4">
      <label>
        <span class="oxide-label mb-2">query</span>
        <input class="oxide-field" bind:value={query} />
      </label>
      <label>
        <span class="oxide-label mb-2">team</span>
        <input class="oxide-field" readonly value="team-context-engine" />
      </label>
      <label>
        <span class="oxide-label mb-2">project</span>
        <input class="oxide-field" readonly value="memora" />
      </label>
      <label>
        <span class="oxide-label mb-2">memory type</span>
        <select class="oxide-field" bind:value={typeFilter}>
          {#each memoryTypes as type (type)}
            <option value={type}>{type === "all" ? "all" : memoryTypeLabel(type)}</option>
          {/each}
        </select>
      </label>
      <div class="grid grid-cols-2 gap-2">
        <button class="oxide-button oxide-button-primary" type="submit"><Search class="size-4" /> Search</button>
        <button class="oxide-button" type="button">Save query</button>
      </div>
    </div>
  </form>

  <div class="min-w-0 overflow-x-auto">
    <table class="oxide-table min-w-[1040px]">
      <thead>
        <tr>
          <th>memory</th>
          <th>status</th>
          <th>signals</th>
          <th>source</th>
          <th>updated</th>
          <th>jobs</th>
        </tr>
      </thead>
      <tbody>
        {#each visibleResults as result (result.memoryId)}
          <tr>
            <td class="max-w-[420px]">
              <div class="font-medium text-oxide-text">{result.title}</div>
              <p class="mt-1 line-clamp-2 text-sm text-oxide-muted">{result.excerpt}</p>
              <div class="mt-2 flex flex-wrap gap-1">
                <Pill>{memoryTypeLabel(result.type)}</Pill><Pill tone={confidenceTone(result.confidence)}>
                  {result.confidence}
                </Pill>
              </div>
            </td>
            <td><Pill tone={statusTone(result.status)}>{result.status}</Pill></td>
            <td class="font-mono text-xs text-oxide-muted">
              lex {result.lexicalRank} / dense {result.denseRank}<br />rrf {result.rrfScore} / rerank
              {result.rerankScore}
            </td>
            <td>
              <button
                class="inline-flex items-center gap-2 text-oxide-blue underline-offset-4 hover:underline"
                type="button"
                onclick={() => onOpenArtifact(result.sourceArtifactId)}
              >
                <ExternalLink class="size-4" /> {result.sourceSpan}
              </button>
            </td>
            <td class="font-mono text-xs text-oxide-muted">{formatDate(result.updatedAt)}</td>
            <td>
              <form method="POST" action="?/enqueueIndexing">
                <input type="hidden" name="memoryId" value={result.memoryId} />
                <button class="oxide-button oxide-button-quiet" type="submit"><Play class="size-4" /> Index</button>
              </form>
            </td>
          </tr>
        {:else}
          <tr>
            <td colspan="6" class="text-center text-oxide-muted">No approved memories match the current filters.</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</section>
