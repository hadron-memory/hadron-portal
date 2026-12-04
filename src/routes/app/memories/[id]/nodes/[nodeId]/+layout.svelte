<!--
  portal#2966: the node page is one component for every node, so a request sent from node A can answer after the
  reader moved to B. The page is remounted per node, and a page instance ends its own in-flight requests when the
  reader leaves its node (see `$lib/forms/late-node-outcome`). The notice that such a request may have gone through
  is held by the `/app` layout (portal#2992: it must outlive this route too), and the page reports to it through
  context.
-->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { page } from '$app/stores';

  let { children }: { children: Snippet } = $props();

  // The loaded node, not the URL's spelling of it: a name and an id for one node must not remount the page.
  const nodeKey = $derived(($page.data as { node?: { id?: string } } | undefined)?.node?.id ?? $page.params.nodeId);
</script>

{#key nodeKey}
  {@render children()}
{/key}
