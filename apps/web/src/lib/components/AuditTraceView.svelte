<script lang="ts">
import { formatDate } from "$lib/format";
import type { AuditEvent, RetrievalTrace } from "$lib/mvp-data";
import { Activity, Clock3, Route } from "lucide-svelte";
import Pill from "./Pill.svelte";

type Props = {
  auditEvents: Array<AuditEvent>;
  traces: Array<RetrievalTrace>;
  selectedTrace: RetrievalTrace;
  onSelectTrace: (traceId: string) => void;
};

let { auditEvents, onSelectTrace, selectedTrace, traces }: Props = $props();

const pathGroups = $derived([
  { label: "lexical", values: selectedTrace.lexicalResultIds },
  { label: "dense", values: selectedTrace.denseResultIds },
  { label: "fused", values: selectedTrace.fusedResultIds },
  { label: "final", values: selectedTrace.finalMemoryIds },
]);
</script>

<div class="grid gap-4 xl:grid-cols-[340px_minmax(0,1fr)]">
  <aside class="oxide-panel h-fit">
    <div class="border-b border-oxide-border px-4 py-3 font-mono text-xs uppercase text-oxide-muted">
      retrieval traces
    </div>
    <div class="divide-y divide-oxide-border">
      {#each traces as trace (trace.id)}
        <button
          class={`block w-full px-4 py-3 text-left ${trace.id === selectedTrace.id ? "bg-oxide-active text-oxide-green" : "hover:bg-oxide-raised"}`}
          type="button"
          onclick={() => onSelectTrace(trace.id)}
        >
          <span class="block text-sm">{trace.query}</span>
          <span class="mt-1 flex items-center gap-2 font-mono text-xs uppercase text-oxide-muted">
            <Clock3 class="size-3" /> {formatDate(trace.createdAt)}
          </span>
        </button>
      {/each}
    </div>
  </aside>

  <section class="space-y-4 min-w-0">
    <div class="oxide-panel p-4">
      <div class="mb-3 flex items-center gap-2 font-mono text-xs uppercase text-oxide-muted">
        <Activity class="size-4" /> trace detail
      </div>
      <h2 class="text-2xl font-medium text-oxide-text">{selectedTrace.query}</h2>
      <div class="mt-4 grid gap-3 md:grid-cols-4">
        <div class="border border-oxide-border bg-oxide-black p-3">
          <div class="font-mono text-xs uppercase text-oxide-muted">caller</div>
          <div class="mt-1 text-sm">{selectedTrace.callerUserId}</div>
        </div>
        <div class="border border-oxide-border bg-oxide-black p-3">
          <div class="font-mono text-xs uppercase text-oxide-muted">team</div>
          <div class="mt-1 text-sm">{selectedTrace.teamId}</div>
        </div>
        <div class="border border-oxide-border bg-oxide-black p-3">
          <div class="font-mono text-xs uppercase text-oxide-muted">project</div>
          <div class="mt-1 text-sm">{selectedTrace.projectIds.join(", ")}</div>
        </div>
        <div class="border border-oxide-border bg-oxide-black p-3">
          <div class="font-mono text-xs uppercase text-oxide-muted">timestamp</div>
          <div class="mt-1 text-sm">{formatDate(selectedTrace.createdAt)}</div>
        </div>
      </div>
    </div>

    <div class="oxide-panel p-4">
      <div class="mb-3 flex items-center gap-2 font-mono text-xs uppercase text-oxide-muted">
        <Route class="size-4" /> retrieval path
      </div>
      <div class="grid gap-3 md:grid-cols-4">
        {#each pathGroups as group (group.label)}
          <div class="border border-oxide-border bg-oxide-black p-3">
            <div class="mb-3 font-mono text-xs uppercase text-oxide-muted">{group.label}</div>
            <div class="space-y-2">
              {#each group.values as value (value)}
                <Pill tone={group.label === "final" ? "success" : "neutral"}>{value}</Pill>
              {/each}
            </div>
          </div>
        {/each}
      </div>
    </div>

    <div class="grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
      <section class="oxide-panel p-4">
        <div class="mb-3 font-mono text-xs uppercase text-oxide-muted">omitted</div>
        <dl class="grid grid-cols-[1fr_auto] gap-y-2 text-sm">
          <dt class="text-oxide-muted">low score</dt>
          <dd>{selectedTrace.omitted.lowScore}</dd>
          <dt class="text-oxide-muted">unauthorized</dt>
          <dd>{selectedTrace.omitted.unauthorized}</dd>
          <dt class="text-oxide-muted">stale</dt>
          <dd>{selectedTrace.omitted.stale}</dd>
          <dt class="text-oxide-muted">duplicate</dt>
          <dd>{selectedTrace.omitted.duplicate}</dd>
        </dl>
      </section>

      <section class="min-w-0 overflow-x-auto">
        <table class="oxide-table min-w-[720px]">
          <thead>
            <tr>
              <th>event</th>
              <th>actor</th>
              <th>target</th>
              <th>metadata</th>
              <th>created</th>
            </tr>
          </thead>
          <tbody>
            {#each auditEvents as event (event.id)}
              <tr>
                <td>{event.action.replaceAll("_", " ")}</td>
                <td>{event.actorUserId}</td>
                <td class="font-mono text-xs text-oxide-muted">{event.targetType}:{event.targetId}</td>
                <td class="font-mono text-xs text-oxide-muted">{JSON.stringify(event.metadata ?? {})}</td>
                <td class="font-mono text-xs text-oxide-muted">{formatDate(event.createdAt)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </section>
    </div>
  </section>
</div>
