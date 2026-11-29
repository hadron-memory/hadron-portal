<!--
  portal#2322 — the App layout: the one place the dark-team banner hangs so
  it shows on EVERY App page — the tabbed App page itself and each child
  route under it (tasks, tasks/new, tasks/[taskId], runs, runs/[runId],
  automations/*, grants, metrics, questions, secrets/[secretId]). No layout
  data: the banner reads the server's answer itself, in the background, so a
  page's first screen never waits on it (ruling 0273) and no layout key can
  shadow a page's (hrn:node:hadronmemory.com:hadron-portal:findings:layout-data-key-shadowed-by-child).
-->
<script lang="ts">
  import { page } from '$app/stores';
  import DarkTeamBanner from '$lib/components/DarkTeamBanner.svelte';

  let { children }: { children: import('svelte').Snippet } = $props();
</script>

{#if $page.params.appId}<DarkTeamBanner appId={$page.params.appId} />{/if}
{@render children()}
