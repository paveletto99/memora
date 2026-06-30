<script lang="ts">
import type { MvpData, WorkbenchView } from "$lib/mvp-data";
import {
    Activity,
    Archive,
    Blocks,
    BookOpen,
    Braces,
    ChevronsUpDown,
    ClipboardList,
    FileText,
    GitCompareArrows,
    Inbox,
    PanelLeft,
    Search,
    ShieldCheck,
    Sparkles,
    UserCircle,
    Zap,
} from "lucide-svelte";
import type { Snippet } from "svelte";

type IconComponent = typeof Inbox;

type Props = {
  activeView: WorkbenchView;
  stats: MvpData["stats"];
  children: Snippet;
  onSelectView: (view: WorkbenchView) => void;
};

const navItems: Array<{ id: WorkbenchView; label: string; count?: keyof MvpData["stats"]; icon: IconComponent }> = [
  { count: "draftCandidates", icon: Inbox, id: "review", label: "Review Queue" },
  { icon: FileText, id: "artifact", label: "Artifact Viewer" },
  { icon: Braces, id: "editor", label: "Memory Editor" },
  { icon: Search, id: "search", label: "Search" },
  { count: "openConflicts", icon: GitCompareArrows, id: "conflicts", label: "Conflict Review" },
  { count: "draftSkills", icon: Sparkles, id: "skills", label: "Skill Review" },
  { count: "workerJobs", icon: ClipboardList, id: "jobs", label: "Worker Jobs" },
  { icon: Activity, id: "audit", label: "Audit / Traces" },
];

const viewTitles: Record<WorkbenchView, string> = {
  artifact: "Artifact Viewer",
  audit: "Audit / Traces",
  conflicts: "Conflict Review",
  editor: "Memory Editor",
  jobs: "Worker Jobs",
  review: "Review Queue",
  search: "Search",
  skills: "Skill Review",
};

let { activeView, children, onSelectView, stats }: Props = $props();
</script>

<div class="min-h-screen bg-oxide-black text-oxide-text">
  <aside class="fixed inset-y-0 left-0 z-20 hidden w-[284px] border-r border-oxide-border bg-oxide-shell lg:block">
    <a class="flex h-[68px] items-center gap-3 border-b border-oxide-border px-4 text-oxide-text" href="#content">
      <span class="grid size-10 grid-cols-3 gap-1 bg-oxide-green-soft p-2" aria-hidden="true">
        <span class="bg-oxide-green"></span>
        <span class="bg-oxide-green/45"></span>
        <span class="bg-oxide-green"></span>
        <span class="bg-oxide-green/55"></span>
        <span class="bg-oxide-green"></span>
        <span class="bg-oxide-green/45"></span>
      </span>
      <span class="min-w-0">
        <span class="block font-mono text-xs uppercase text-oxide-muted">Memora</span>
        <span class="block truncate text-lg font-medium text-oxide-text">team-context</span>
      </span>
    </a>

    <div class="border-b border-oxide-border p-4">
      <button class="oxide-button w-full justify-between font-mono text-xs uppercase text-oxide-muted" type="button">
        <span class="inline-flex items-center gap-2"><Zap class="size-4" /> Jump to</span>
        <span>Ctrl+K</span>
      </button>
    </div>

    <nav class="p-4" aria-label="Workspace navigation">
      <div class="mb-3 font-mono text-xs uppercase text-oxide-dim">memora</div>
      <ul class="space-y-1">
        {#each navItems as item (item.id)}
          {@const Icon = item.icon}
          <li>
            <button
              aria-current={activeView === item.id ? "page" : undefined}
              class={`flex min-h-9 w-full items-center justify-between border px-3 text-left text-sm transition ${
                activeView === item.id
                  ? "border-oxide-active bg-oxide-active text-oxide-green"
                  : "border-transparent text-oxide-muted hover:border-oxide-border hover:bg-oxide-raised hover:text-oxide-text"
              }`}
              type="button"
              onclick={() => onSelectView(item.id)}
            >
              <span class="inline-flex items-center gap-2"><Icon class="size-4" /> {item.label}</span>
              {#if item.count}
                <span class="font-mono text-xs">{stats[item.count]}</span>
              {/if}
            </button>
          </li>
        {/each}
      </ul>
    </nav>

    <div class="absolute inset-x-0 bottom-0 border-t border-oxide-border p-4">
      <a
        class="flex min-h-9 items-center gap-2 text-sm text-oxide-muted hover:text-oxide-text"
        href="https://docs.oxide.computer"
        rel="noreferrer"
      >
        <BookOpen class="size-4" /> Docs
      </a>
    </div>
  </aside>

  <div class="lg:pl-[284px]">
    <header
      class="sticky top-0 z-10 flex h-[68px] items-center justify-between border-b border-oxide-border bg-oxide-shell/95 px-4 lg:px-6"
    >
      <div class="flex min-w-0 items-center gap-3">
        <PanelLeft class="size-5 text-oxide-muted lg:hidden" />
        <span class="truncate text-base text-oxide-text">{viewTitles[activeView]}</span>
      </div>
      <div class="flex items-center gap-2">
        <button class="oxide-button hidden md:inline-flex" type="button"><Blocks class="size-4" /> Silo</button>
        <button class="oxide-button" type="button">
          <ShieldCheck class="size-4 text-oxide-green" /> Reviewer
          <ChevronsUpDown class="size-4 text-oxide-dim" />
        </button>
        <button class="oxide-button" type="button"><UserCircle class="size-4" /> Hannah Arendt</button>
      </div>
    </header>

    <main id="content" class="min-h-[calc(100vh-68px)] px-4 py-8 lg:px-12">
      <div class="mb-8 flex flex-col gap-5 xl:flex-row xl:items-end xl:justify-between">
        <div>
          <div class="mb-3 flex items-center gap-2 font-mono text-xs uppercase text-oxide-muted">
            <Archive class="size-4" /> team-context-engine / memora
          </div>
          <h1 class="flex items-center gap-3 text-4xl font-medium text-oxide-green">
            {#if activeView === "review"}
              <Inbox class="size-9" />
            {:else if activeView === "artifact"}
              <FileText class="size-9" />
            {:else if activeView === "editor"}
              <Braces class="size-9" />
            {:else if activeView === "search"}
              <Search class="size-9" />
            {:else if activeView === "conflicts"}
              <GitCompareArrows class="size-9" />
            {:else if activeView === "skills"}
              <Sparkles class="size-9" />
            {:else if activeView === "jobs"}
              <ClipboardList class="size-9" />
            {:else}
              <Activity class="size-9" />
            {/if}
            {viewTitles[activeView]}
          </h1>
        </div>
        <div class="grid grid-cols-2 gap-2 sm:grid-cols-5">
          <div class="oxide-panel px-3 py-2">
            <div class="font-mono text-xs uppercase text-oxide-muted">draft</div>
            <div class="text-2xl text-oxide-text">{stats.draftCandidates}</div>
          </div>
          <div class="oxide-panel px-3 py-2">
            <div class="font-mono text-xs uppercase text-oxide-muted">risk</div>
            <div class="text-2xl text-oxide-amber">{stats.riskyCandidates}</div>
          </div>
          <div class="oxide-panel px-3 py-2">
            <div class="font-mono text-xs uppercase text-oxide-muted">conflict</div>
            <div class="text-2xl text-oxide-red">{stats.openConflicts}</div>
          </div>
          <div class="oxide-panel px-3 py-2">
            <div class="font-mono text-xs uppercase text-oxide-muted">skills</div>
            <div class="text-2xl text-oxide-blue">{stats.draftSkills}</div>
          </div>
          <div class="oxide-panel px-3 py-2">
            <div class="font-mono text-xs uppercase text-oxide-muted">jobs</div>
            <div class="text-2xl text-oxide-green">{stats.workerJobs}</div>
          </div>
        </div>
      </div>

      {@render children()}
    </main>
  </div>
</div>
