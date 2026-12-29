<script lang="ts">
import ArtifactViewer from "$lib/components/ArtifactViewer.svelte";
import AuditTraceView from "$lib/components/AuditTraceView.svelte";
import ConflictReview from "$lib/components/ConflictReview.svelte";
import EmptyState from "$lib/components/EmptyState.svelte";
import MemoryEditor from "$lib/components/MemoryEditor.svelte";
import MvpShell from "$lib/components/MvpShell.svelte";
import ReviewQueue from "$lib/components/ReviewQueue.svelte";
import SearchView from "$lib/components/SearchView.svelte";
import SkillReview from "$lib/components/SkillReview.svelte";
import WorkerJobs from "$lib/components/WorkerJobs.svelte";
import { createEditorDraft } from "$lib/mvp-data";
import type { EditorDraft, WorkbenchView } from "$lib/mvp-data";
import type { ActionData, PageData } from "./$types";

let { data, form }: { data: PageData; form: ActionData } = $props();

let activeView = $state<WorkbenchView>("review");
let selectedCandidateId = $state("");
let selectedArtifactId = $state("");
let selectedConflictId = $state("");
let selectedSkillId = $state("");
let selectedTraceId = $state("");
let editorDraft = $state<EditorDraft | undefined>();

const selectedCandidate = $derived(
  data.mvp.candidates.find((candidate) => candidate.id === selectedCandidateId) ?? data.mvp.candidates[0],
);
const selectedArtifact = $derived(
  data.mvp.artifacts.find((artifact) => artifact.id === (selectedArtifactId || selectedCandidate?.sourceArtifactId)) ??
    data.mvp.artifacts[0],
);
const selectedConflict = $derived(
  data.mvp.conflicts.find((conflict) => conflict.id === selectedConflictId) ?? data.mvp.conflicts[0],
);
const selectedSkill = $derived(data.mvp.skills.find((skill) => skill.id === selectedSkillId) ?? data.mvp.skills[0]);
const selectedTrace = $derived(data.mvp.traces.find((trace) => trace.id === selectedTraceId) ?? data.mvp.traces[0]);
const visibleDraft = $derived(selectedCandidate ? (editorDraft ?? createEditorDraft(selectedCandidate)) : undefined);

function selectCandidate(candidateId: string): void {
  const candidate = data.mvp.candidates.find((item) => item.id === candidateId);

  if (!candidate) {
    return;
  }

  selectedCandidateId = candidate.id;
  selectedArtifactId = candidate.sourceArtifactId;
  editorDraft = createEditorDraft(candidate);
}

function openArtifact(artifactId: string): void {
  selectedArtifactId = artifactId;
  activeView = "artifact";
}

function openCandidate(candidateId: string): void {
  selectCandidate(candidateId);
  activeView = "review";
}

function openEditor(candidateId: string): void {
  selectCandidate(candidateId);
  activeView = "editor";
}

function openConflict(conflictId: string): void {
  selectedConflictId = conflictId;
  activeView = "conflicts";
}
</script>

<svelte:head>
  <title>Memora Web MVP</title>
  <meta name="description" content="Human review console for Team Context Engine memory workflows." />
</svelte:head>

<MvpShell
  {activeView}
  stats={data.mvp.stats}
  onSelectView={(view) => {
    activeView = view;
  }}
>
  {#if form?.error}
    <div class="mb-4 border border-oxide-red/50 bg-oxide-red-soft px-4 py-3 text-sm text-oxide-red">{form.error}</div>
  {:else if form?.message}
    <div class="mb-4 border border-oxide-green/50 bg-oxide-green-soft px-4 py-3 text-sm text-oxide-green">
      {form.message}
    </div>
  {/if}

  {#if activeView === "review"}
    {#if selectedCandidate}
      <ReviewQueue
        candidates={data.mvp.candidates}
        conflicts={data.mvp.conflicts}
        {selectedCandidate}
        onOpenArtifact={openArtifact}
        onOpenConflict={openConflict}
        onOpenEditor={openEditor}
        onSelectCandidate={selectCandidate}
      />
    {:else}
      <EmptyState
        title="No draft candidates"
        description="The review queue is empty for the configured team and project scope."
      />
    {/if}
  {:else if activeView === "artifact"}
    {#if selectedArtifact}
      <ArtifactViewer
        artifacts={data.mvp.artifacts}
        candidates={data.mvp.candidates}
        memories={data.mvp.approvedMemories}
        {selectedArtifact}
        onOpenCandidate={openCandidate}
        onSelectArtifact={(artifactId) => {
          selectedArtifactId = artifactId;
        }}
      />
    {:else}
      <EmptyState
        title="No source artifacts"
        description="No raw artifacts are visible in the configured GraphQL scope."
      />
    {/if}
  {:else if activeView === "editor"}
    {#if selectedCandidate && visibleDraft}
      <MemoryEditor
        artifacts={data.mvp.artifacts}
        draft={visibleDraft}
        sourceCandidate={selectedCandidate}
        onOpenArtifact={openArtifact}
        onReset={() => {
          editorDraft = createEditorDraft(selectedCandidate);
        }}
        onUpdate={(patch) => {
          editorDraft = { ...visibleDraft, ...patch };
        }}
      />
    {:else}
      <EmptyState
        title="No editable draft"
        description="Create or import a candidate before opening the memory editor."
      />
    {/if}
  {:else if activeView === "search"}
    <SearchView results={data.mvp.searchResults} onOpenArtifact={openArtifact} />
  {:else if activeView === "conflicts"}
    {#if selectedConflict}
      <ConflictReview
        conflicts={data.mvp.conflicts}
        memories={data.mvp.approvedMemories}
        candidates={data.mvp.candidates}
        {selectedConflict}
        onOpenCandidate={openCandidate}
        onSelectConflict={(conflictId) => {
          selectedConflictId = conflictId;
        }}
      />
    {:else}
      <EmptyState title="No open conflicts" description="There are no visible memory conflicts for this scope." />
    {/if}
  {:else if activeView === "skills"}
    {#if selectedSkill}
      <SkillReview
        memories={data.mvp.approvedMemories}
        candidates={data.mvp.candidates}
        {selectedSkill}
        skills={data.mvp.skills}
        onOpenCandidate={openCandidate}
        onSelectSkill={(skillId) => {
          selectedSkillId = skillId;
        }}
      />
    {:else}
      <EmptyState
        title="No skill drafts"
        description="Generated skills will appear here after they are created for review."
      />
    {/if}
  {:else if activeView === "jobs"}
    <WorkerJobs jobs={data.mvp.jobs} onOpenArtifact={openArtifact} />
  {:else}
    {#if selectedTrace}
      <AuditTraceView
        auditEvents={data.mvp.auditEvents}
        {selectedTrace}
        traces={data.mvp.traces}
        onSelectTrace={(traceId) => {
          selectedTraceId = traceId;
        }}
      />
    {:else}
      <EmptyState
        title="No retrieval traces"
        description="Trace records will appear after retrieval requests are executed and audited."
      />
    {/if}
  {/if}
</MvpShell>
