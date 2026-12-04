<!--
  portal#2966: the node page is one component for every node, so a request sent from node A can answer after the
  reader moved to B. The page is remounted per node, and a page instance ends its own in-flight requests when the
  reader leaves its node (see `$lib/forms/late-node-outcome`). What cannot live inside the remounted page is the
  notice that such a request may have gone through, so it is held here, outside the key, and the page reports to
  it through context.
-->
<script lang="ts">
  import { setContext, type Snippet } from 'svelte';
  import { page } from '$app/stores';
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  import Urn from '$lib/components/Urn.svelte';
  import { t } from '$lib/i18n/t';
  import { LATE_NODE_OUTCOME, type LateNodeOutcome, type ReportLateOutcome } from '$lib/forms/late-node-outcome';

  let { children }: { children: Snippet } = $props();

  // The loaded node, not the URL's spelling of it: a name and an id for one node must not remount the page.
  const nodeKey = $derived(($page.data as { node?: { id?: string } } | undefined)?.node?.id ?? $page.params.nodeId);

  let late = $state.raw<LateNodeOutcome[]>([]);
  const report: ReportLateOutcome = (outcome) => {
    if (late.some((l) => l.urn === outcome.urn)) return;
    late = [...late, outcome];
  };
  setContext(LATE_NODE_OUTCOME, report);
</script>

<LiveRegion data-testid="late-node-outcome-region">
  {#each late as outcome (outcome.urn)}
    <div data-testid="late-node-outcome" class="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
      <p class="break-words">{t('node.late-outcome', 'A request sent from {name} was still waiting when you left it. It may or may not have gone through. Check it there before you repeat it.', { name: outcome.name })}</p>
      <Urn value={outcome.urn} type="node" linked />
      <button
        type="button"
        class="mt-2 min-h-11 min-w-11 text-sm underline"
        onclick={() => { late = late.filter((l) => l !== outcome); }}
      >{t('common.dismiss', 'Dismiss')}</button>
    </div>
  {/each}
</LiveRegion>

{#key nodeKey}
  {@render children()}
{/key}
