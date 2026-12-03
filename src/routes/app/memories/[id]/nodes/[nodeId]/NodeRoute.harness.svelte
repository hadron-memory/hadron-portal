<!--
  The node route as the router mounts it: the page inside the route's own `+layout.svelte` when there is one.
  A test mounts this, then "navigates" by changing the stub page store and `data`, so a change to the layout
  (the per-node remount of portal#2966) is part of what runs. Without a layout it renders the page alone, which
  is the route as it stood before that change.
-->
<script lang="ts">
  import Page from './+page.svelte';

  const layouts = import.meta.glob('./+layout.svelte', { eager: true }) as Record<string, { default: typeof Page }>;
  const Layout = layouts['./+layout.svelte']?.default as unknown as typeof Page | undefined;

  let { data, form }: { data: Record<string, unknown>; form: unknown } = $props();
</script>

{#if Layout}
  <Layout>
    {#snippet children()}<Page {data} {form} />{/snippet}
  </Layout>
{:else}
  <Page {data} {form} />
{/if}
