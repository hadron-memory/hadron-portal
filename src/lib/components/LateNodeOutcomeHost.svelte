<!--
  portal#2966 / #2992: a request left in flight on a node page is ended when the reader leaves that node, and the
  reader is told it may or may not have gone through. The notice cannot live in the node route (it is destroyed with
  it when the reader leaves for any other route), so the `/app` layout holds it here, above the keyed route outlet,
  and node pages report to it through context. Held in memory only: a reload or a sign-out starts with none.
-->
<script lang="ts">
  import { setContext, type Snippet } from 'svelte';
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  import Urn from '$lib/components/Urn.svelte';
  import { t } from '$lib/i18n/t';
  import { LATE_NODE_OUTCOME, type LateNodeOutcome, type ReportLateOutcome } from '$lib/forms/late-node-outcome';

  let { children }: { children: Snippet } = $props();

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

{@render children()}
