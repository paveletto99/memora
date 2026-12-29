<script lang="ts">
import { DatabaseZap } from "lucide-svelte";

type Props = {
  description: string;
  title: string;
};

let { description, title }: Props = $props();
</script>

<section class="oxide-panel grid min-h-[320px] place-items-center p-8 text-center">
  <div class="max-w-md">
    <div
      class="mx-auto mb-4 grid size-12 place-items-center border border-oxide-border bg-oxide-raised text-oxide-green"
    >
      <DatabaseZap class="size-5" />
    </div>
    <h2 class="text-xl font-medium text-oxide-text">{title}</h2>
    <p class="mt-2 text-sm leading-6 text-oxide-muted">{description}</p>
  </div>
</section>
