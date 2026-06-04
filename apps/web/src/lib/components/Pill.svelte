<script lang="ts">
import type { Snippet } from "svelte";
import type { BadgeTone } from "$lib/mvp-data";

type Props = {
  tone?: BadgeTone;
  children: Snippet;
};

let { tone = "neutral", children }: Props = $props();

const toneClass = $derived(
  {
    accent: "border-oxide-blue/50 bg-oxide-blue-soft text-oxide-blue",
    danger: "border-oxide-red/50 bg-oxide-red-soft text-oxide-red",
    neutral: "border-oxide-border bg-oxide-raised text-oxide-muted",
    success: "border-oxide-green/50 bg-oxide-green-soft text-oxide-green",
    violet: "border-oxide-violet/50 bg-oxide-violet-soft text-oxide-violet",
    warning: "border-oxide-amber/50 bg-oxide-amber-soft text-oxide-amber",
  }[tone],
);
</script>

<span class={`inline-flex min-h-6 items-center border px-2 py-0.5 font-mono text-xs uppercase ${toneClass}`}>
  {@render children()}
</span>
