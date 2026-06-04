<script lang="ts">
import ArtifactViewer from "$lib/components/ArtifactViewer.svelte";
import AuditTraceView from "$lib/components/AuditTraceView.svelte";
import ConflictReview from "$lib/components/ConflictReview.svelte";
import MemoryEditor from "$lib/components/MemoryEditor.svelte";
import MvpShell from "$lib/components/MvpShell.svelte";
import ReviewQueue from "$lib/components/ReviewQueue.svelte";
import SearchView from "$lib/components/SearchView.svelte";
import SkillReview from "$lib/components/SkillReview.svelte";
import { createEditorDraft, type EditorDraft, type WorkbenchView } from "$lib/mvp-data";
import type { PageData } from "./$types";

let { data }: { data: PageData } = $props();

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
  data.mvp.artifacts.find((artifact) => artifact.id === (selectedArtifactId || selectedCandidate.sourceArtifactId)) ??
    data.mvp.artifacts[0],
);
const selectedConflict = $derived(
  data.mvp.conflicts.find((conflict) => conflict.id === selectedConflictId) ?? data.mvp.conflicts[0],
);
const selectedSkill = $derived(data.mvp.skills.find((skill) => skill.id === selectedSkillId) ?? data.mvp.skills[0]);
const selectedTrace = $derived(data.mvp.traces.find((trace) => trace.id === selectedTraceId) ?? data.mvp.traces[0]);
const visibleDraft = $derived(editorDraft ?? createEditorDraft(selectedCandidate));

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
  {#if activeView === "review"}
    <ReviewQueue
      candidates={data.mvp.candidates}
      conflicts={data.mvp.conflicts}
      selectedCandidate={selectedCandidate}
      onOpenArtifact={openArtifact}
      onOpenConflict={openConflict}
      onOpenEditor={openEditor}
      onSelectCandidate={selectCandidate}
    />
  {:else if activeView === "artifact"}
    <ArtifactViewer
      artifacts={data.mvp.artifacts}
      candidates={data.mvp.candidates}
      memories={data.mvp.approvedMemories}
      selectedArtifact={selectedArtifact}
      onOpenCandidate={openCandidate}
      onSelectArtifact={(artifactId) => {
        selectedArtifactId = artifactId;
      }}
    />
  {:else if activeView === "editor"}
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
  {:else if activeView === "search"}
    <SearchView results={data.mvp.searchResults} onOpenArtifact={openArtifact} />
  {:else if activeView === "conflicts"}
    <ConflictReview
      conflicts={data.mvp.conflicts}
      memories={data.mvp.approvedMemories}
      candidates={data.mvp.candidates}
      selectedConflict={selectedConflict}
      onOpenCandidate={openCandidate}
      onSelectConflict={(conflictId) => {
        selectedConflictId = conflictId;
      }}
    />
  {:else if activeView === "skills"}
    <SkillReview
      memories={data.mvp.approvedMemories}
      candidates={data.mvp.candidates}
      selectedSkill={selectedSkill}
      skills={data.mvp.skills}
      onOpenCandidate={openCandidate}
      onSelectSkill={(skillId) => {
        selectedSkillId = skillId;
      }}
    />
  {:else}
    <AuditTraceView
      auditEvents={data.mvp.auditEvents}
      selectedTrace={selectedTrace}
      traces={data.mvp.traces}
      onSelectTrace={(traceId) => {
        selectedTraceId = traceId;
      }}
    />
  {/if}
</MvpShell>
