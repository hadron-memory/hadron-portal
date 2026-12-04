<!--
  portal#2992: the real `/app` layout around either the node route or another /app route, chosen by the stub page
  store's route id, the way the router chooses what the layout's outlet renders. The notice that a left-behind
  request may have gone through has to outlive the node route, so it is the app layout that is under test here.
-->
<script lang="ts">
  import type { Component } from 'svelte';
  import { page } from '$app/stores';
  import AppLayout from '../../../../+layout.svelte';
  import NodeRoute from './NodeRoute.harness.svelte';

  const Layout = AppLayout as unknown as Component<{ data: Record<string, unknown>; children: import('svelte').Snippet }>;
  let { data, layoutData, form }: { data: Record<string, unknown>; layoutData: Record<string, unknown>; form: unknown } = $props();
</script>

<Layout data={layoutData}>
  {#snippet children()}
    {#if $page.route.id === '/app/memories/[id]/nodes/[nodeId]'}
      <NodeRoute {data} {form} hosted={false} />
    {:else}
      <main data-testid="other-route" data-route={$page.route.id}>{$page.route.id}</main>
    {/if}
  {/snippet}
</Layout>
