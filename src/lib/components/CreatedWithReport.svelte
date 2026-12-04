<script lang="ts">
  // portal#2979: a create that would have redirected stays while its report is read. The form is gone
  // by then, so the act cannot be submitted twice.
  import DoorGrantReport from '$lib/components/DoorGrantReport.svelte';
  import type { DoorGrantOutcome } from '$lib/grants/door-report';

  let { outcome, done, href, openLabel }: { outcome?: DoorGrantOutcome | null; done?: string; href?: string; openLabel: string } = $props();
</script>

{#if href}<p class="font-medium text-zinc-900 dark:text-white">{done}</p>{/if}
<DoorGrantReport {outcome} />
{#if href}
  <a class="inline-block rounded-lg bg-amber-500 px-4 py-2 text-sm font-medium text-white" {href}>{openLabel}</a>
{/if}
