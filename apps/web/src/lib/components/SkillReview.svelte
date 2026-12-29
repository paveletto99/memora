<script lang="ts">
import { formatDate, statusTone } from "$lib/format";
import type { ApprovedMemory, ReviewCandidate, SkillDraft } from "$lib/mvp-data";
import { Archive, Check, Code2, GitBranch, Sparkles, X } from "lucide-svelte";
import Pill from "./Pill.svelte";

type Props = {
  skills: Array<SkillDraft>;
  selectedSkill: SkillDraft;
  memories: Array<ApprovedMemory>;
  candidates: Array<ReviewCandidate>;
  onSelectSkill: (skillId: string) => void;
  onOpenCandidate: (candidateId: string) => void;
};

let { candidates, memories, onOpenCandidate, onSelectSkill, selectedSkill, skills }: Props = $props();

const versionHistory = $derived(
  skills.filter((skill) => skill.parentSkillId === selectedSkill.parentSkillId).sort(compareSkillVersions),
);
const supersededSkill = $derived(skills.find((skill) => skill.id === selectedSkill.supersedesSkillId));

function sourceTitle(id: string): string {
  return (
    memories.find((memory) => memory.id === id)?.title ??
    candidates.find((candidate) => candidate.id === id)?.title ??
    id
  );
}

function isCandidate(id: string): boolean {
  return candidates.some((candidate) => candidate.id === id);
}

function compareSkillVersions(left: SkillDraft, right: SkillDraft): number {
  if (left.isLatestApproved !== right.isLatestApproved) {
    return left.isLatestApproved ? -1 : 1;
  }

  return right.updatedAt.localeCompare(left.updatedAt);
}
</script>

<div class="grid gap-4 xl:grid-cols-[340px_minmax(0,1fr)]">
  <aside class="oxide-panel h-fit">
    <div class="border-b border-oxide-border px-4 py-3 font-mono text-xs uppercase text-oxide-muted">
      skill versions
    </div>
    <div class="divide-y divide-oxide-border">
      {#each skills as skill (skill.id)}
        <button
          class={`block w-full px-4 py-3 text-left ${skill.id === selectedSkill.id ? "bg-oxide-active text-oxide-green" : "hover:bg-oxide-raised"}`}
          type="button"
          onclick={() => onSelectSkill(skill.id)}
        >
          <span class="flex items-center gap-2 text-sm"><Sparkles class="size-4" /> {skill.name}</span>
          <span class="mt-2 flex flex-wrap gap-2">
            <Pill tone={statusTone(skill.status)}>{skill.status}</Pill>
            <Pill>{skill.version}</Pill>
            {#if skill.isLatestApproved}
              <Pill tone="accent">latest</Pill>
            {/if}
          </span>
        </button>
      {/each}
    </div>
  </aside>

  <section class="grid gap-4 2xl:grid-cols-[minmax(0,1fr)_360px]">
    <div class="oxide-panel min-w-0">
      <div class="border-b border-oxide-border px-4 py-3">
        <div class="mb-2 flex flex-wrap items-center gap-2">
          <Pill tone={statusTone(selectedSkill.status)}>{selectedSkill.status}</Pill>
          <Pill>{selectedSkill.version}</Pill>
          {#if selectedSkill.isLatestApproved}
            <Pill tone="accent">latest approved</Pill>
          {/if}
        </div>
        <h2 class="text-2xl font-medium text-oxide-text">{selectedSkill.name}</h2>
        <p class="mt-2 text-sm text-oxide-muted">{selectedSkill.description}</p>
      </div>

      <div class="p-4">
        <div class="mb-2 flex items-center gap-2 font-mono text-xs uppercase text-oxide-muted">
          <Code2 class="size-4" /> prompt template
        </div>
        <pre
          class="overflow-x-auto border border-oxide-border bg-oxide-black p-4 text-sm leading-6 text-oxide-text whitespace-pre-wrap"
          >{selectedSkill.promptTemplate}</pre>
      </div>
    </div>

    <aside class="space-y-4">
      <section class="oxide-panel p-4">
        <div class="mb-3 font-mono text-xs uppercase text-oxide-muted">required tools</div>
        <div class="flex flex-wrap gap-2">
          {#each selectedSkill.requiredTools as tool (tool)}
            <Pill tone="accent">{tool}</Pill>
          {/each}
        </div>
      </section>

      <section class="oxide-panel p-4">
        <div class="mb-3 font-mono text-xs uppercase text-oxide-muted">source memories</div>
        <div class="space-y-2">
          {#each selectedSkill.sourceMemoryIds as memoryId (memoryId)}
            <button
              class="block w-full border border-oxide-border bg-oxide-black p-3 text-left text-sm hover:bg-oxide-raised"
              type="button"
              onclick={() => {
                if (isCandidate(memoryId)) {
                  onOpenCandidate(memoryId);
                }
              }}
            >
              <span class="block text-oxide-text">{sourceTitle(memoryId)}</span>
              <span class="mt-1 block font-mono text-xs uppercase text-oxide-muted">{memoryId}</span>
            </button>
          {/each}
        </div>
      </section>

      <section class="oxide-panel p-4">
        <div class="mb-3 flex items-center gap-2 font-mono text-xs uppercase text-oxide-muted">
          <GitBranch class="size-4" /> version history
        </div>
        <div class="space-y-2">
          {#each versionHistory as skill (skill.id)}
            <button
              class={`block w-full border p-3 text-left text-sm ${skill.id === selectedSkill.id ? "border-oxide-active bg-oxide-active" : "border-oxide-border bg-oxide-black hover:bg-oxide-raised"}`}
              type="button"
              onclick={() => onSelectSkill(skill.id)}
            >
              <span class="flex flex-wrap items-center gap-2">
                <span class="font-mono text-xs uppercase text-oxide-muted">{skill.version}</span>
                <Pill tone={statusTone(skill.status)}>{skill.status}</Pill>
                {#if skill.isLatestApproved}
                  <Pill tone="accent">latest</Pill>
                {/if}
              </span>
              <span class="mt-1 block text-oxide-muted">{formatDate(skill.updatedAt)}</span>
            </button>
          {/each}
        </div>
      </section>

      <section class="oxide-panel p-4">
        <div class="grid grid-cols-[90px_1fr] gap-y-2 text-sm">
          <div class="text-oxide-muted">owner</div>
          <div>{selectedSkill.ownerTeamId}</div>
          <div class="text-oxide-muted">project</div>
          <div>{selectedSkill.projectId}</div>
          <div class="text-oxide-muted">parent</div>
          <div class="font-mono text-xs break-all">{selectedSkill.parentSkillId}</div>
          {#if supersededSkill}
            <div class="text-oxide-muted">supersedes</div>
            <button
              class="text-left text-oxide-green hover:text-oxide-text"
              type="button"
              onclick={() => onSelectSkill(supersededSkill.id)}
            >
              {supersededSkill.version}
            </button>
          {/if}
          <div class="text-oxide-muted">created</div>
          <div>{formatDate(selectedSkill.createdAt)}</div>
          <div class="text-oxide-muted">updated</div>
          <div>{formatDate(selectedSkill.updatedAt)}</div>
          {#if selectedSkill.approvedBy}
            <div class="text-oxide-muted">approved</div>
            <div>
              {selectedSkill.approvedBy} - {selectedSkill.approvedAt ? formatDate(selectedSkill.approvedAt) : ""}
            </div>
          {/if}
          {#if selectedSkill.deprecatedAt}
            <div class="text-oxide-muted">deprecated</div>
            <div>{formatDate(selectedSkill.deprecatedAt)}</div>
          {/if}
          {#if selectedSkill.reviewNotes}
            <div class="text-oxide-muted">notes</div>
            <div>{selectedSkill.reviewNotes}</div>
          {/if}
        </div>
      </section>

      <section class="oxide-panel p-4">
        <div class="mb-3 font-mono text-xs uppercase text-oxide-muted">actions</div>
        <div class="grid gap-2">
          {#if selectedSkill.status === "draft"}
            <form class="grid gap-2" method="POST" action="?/approveSkill">
              <input type="hidden" name="skillId" value={selectedSkill.id} />
              <textarea
                class="min-h-20 border border-oxide-border bg-oxide-black p-3 text-sm text-oxide-text"
                name="reviewNotes"
                placeholder="Review notes"
              ></textarea>
              <button class="oxide-button oxide-button-primary w-full" type="submit">
                <Check class="size-4" /> Approve skill
              </button>
            </form>
            <form class="grid gap-2" method="POST" action="?/rejectSkill">
              <input type="hidden" name="skillId" value={selectedSkill.id} />
              <textarea
                class="min-h-16 border border-oxide-border bg-oxide-black p-3 text-sm text-oxide-text"
                name="reviewNotes"
                placeholder="Review notes"
              ></textarea>
              <button class="oxide-button w-full" type="submit"><X class="size-4" /> Reject skill</button>
            </form>
          {:else if selectedSkill.status === "approved"}
            <form method="POST" action="?/createSkillVersion">
              <input type="hidden" name="skillId" value={selectedSkill.id} />
              <button class="oxide-button oxide-button-primary w-full" type="submit">
                <GitBranch class="size-4" /> New draft version
              </button>
            </form>
            <form class="grid gap-2" method="POST" action="?/deprecateSkill">
              <input type="hidden" name="skillId" value={selectedSkill.id} />
              <textarea
                class="min-h-16 border border-oxide-border bg-oxide-black p-3 text-sm text-oxide-text"
                name="reviewNotes"
                placeholder="Review notes"
              ></textarea>
              <button class="oxide-button w-full" type="submit"><Archive class="size-4" /> Deprecate skill</button>
            </form>
          {:else if selectedSkill.status === "deprecated"}
            <form method="POST" action="?/createSkillVersion">
              <input type="hidden" name="skillId" value={selectedSkill.id} />
              <button class="oxide-button oxide-button-primary w-full" type="submit">
                <GitBranch class="size-4" /> New draft version
              </button>
            </form>
          {:else}
            <Pill tone={statusTone(selectedSkill.status)}>{selectedSkill.status}</Pill>
          {/if}
        </div>
      </section>
    </aside>
  </section>
</div>
