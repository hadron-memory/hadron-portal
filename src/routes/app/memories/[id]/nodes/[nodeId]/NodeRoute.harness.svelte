<!--
  The node route as the router mounts it: the page inside the route's own `+layout.svelte` when there is one.
  A test mounts this, then "navigates" by changing the stub page store and `data`, so a change to the layout
  (the per-node remount of portal#2966) is part of what runs. Without a layout it renders the page alone, which
  is the route as it stood before that change.
-->
<script lang="ts">
  import type { Component, Snippet } from 'svelte';
  import RoutePage from './+page.svelte';
  import LateNodeOutcomeHost from '$lib/components/LateNodeOutcomeHost.svelte';

  // The route's own types are the page's; a harness feeds it test data, so it is typed loosely here.
  const Page = RoutePage as unknown as Component<{ data: Record<string, unknown>; form: unknown }>;
  const layouts = import.meta.glob('./+layout.svelte', { eager: true }) as Record<string, { default: unknown }>;
  const Layout = layouts['./+layout.svelte']?.default as Component<{ children: Snippet }> | undefined;

  let { data, form, hosted = true }: { data: Record<string, unknown>; form: unknown; hosted?: boolean } = $props();
</script>

{#snippet route()}
  {#if Layout}
    <Layout>
      {#snippet children()}<Page {data} {form} />{/snippet}
    </Layout>
  {:else}
    <Page {data} {form} />
  {/if}
{/snippet}

<!-- The `/app` layout's host holds the notice (portal#2992); a harness without that layout stands it in. -->
{#if hosted}
  <LateNodeOutcomeHost>{@render route()}</LateNodeOutcomeHost>
{:else}
  {@render route()}
{/if}
