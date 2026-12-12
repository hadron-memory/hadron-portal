<!--
  portal#3064: the Agent page's Nodes tab. The page no longer loads nodes; this reads them when the tab first opens, and
  the feed (owned by the page) keeps the answer. The loading, empty and error states sit in regions that are mounted
  before their text appears.
-->
<script lang="ts">
  import { untrack } from 'svelte';
  import MemoryBrowser from '$lib/components/MemoryBrowser.svelte';
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  import { t } from '$lib/i18n/t';
  import type { AgentNodesFeed } from '$lib/agent-nodes-feed.svelte';
  import { RetryFocus, firstShownOf } from '$lib/retry-focus.svelte';

  let { feed, multiMemory, writableMemoryIds, scopeMemoryIds }: {
    feed: AgentNodesFeed;
    multiMemory: boolean;
    writableMemoryIds: string[];
    scopeMemoryIds: string[];
  } = $props();

  // portal#3074: Retry stays mounted and focused while it reads; on success focus goes to the first row, else the status region.
  const retry = new RetryFocus();
  let root = $state<HTMLElement>();

  // The page hands over a new feed when the agent (or its memory scope) changes while this tab stays mounted, so the
  // read follows the prop, not the mount. Untracked: load() reads the feed's own status and must not re-run itself.
  $effect(() => {
    const f = feed;
    untrack(() => { void f.load(); });
  });
  // A retry in flight for the old feed must not keep the button disabled, or move focus, for the new one.
  $effect(() => {
    void feed;
    untrack(() => retry.invalidate());
  });
</script>

<div bind:this={root}>
<LiveRegion data-testid="agent-nodes-status">
  {#if feed.status === 'loading'}
    <p class="mb-3 text-sm text-zinc-500 dark:text-zinc-400">{t('agent.nodes.loading', 'Loading nodes…')}</p>
  {:else if feed.status === 'ready' && feed.nodes.length === 0}
    <p class="mb-3 text-sm text-zinc-500 dark:text-zinc-400">{t('agent.nodes.empty', 'No nodes')}</p>
  {/if}
</LiveRegion>
<div class="mb-3 flex flex-wrap items-center gap-3 empty:m-0">
  <p role="alert" class="empty:hidden rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200" data-testid="agent-nodes-error">{#if feed.status === 'error'}{t('agent.nodes.load-failed', 'Could not load this agent’s nodes.')}{/if}</p>
  {#if feed.status === 'error' || retry.pending}
    <button type="button" aria-disabled={retry.ariaDisabled()} class="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-50 aria-disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-800"
      onclick={(e) => retry.run(e.currentTarget, () => feed.retry(), () => firstShownOf(root, ['a.node-link', 'td a[href]']), () => root?.querySelector<HTMLElement>('[data-testid="agent-nodes-status"]'))}>{t('agent.nodes.retry', 'Retry')}</button>
  {/if}
</div>

{#if feed.status === 'ready' && feed.nodes.length > 0}
  <MemoryBrowser nodes={feed.nodes} nodesTotal={feed.total} {multiMemory} {writableMemoryIds} {scopeMemoryIds} />
  <div class="mt-3 flex flex-wrap items-center gap-3">
    <!-- The browser quotes "N of M" only when it has an exact M. With none, the cut still has to be said. -->
    {#if feed.cursor !== null && feed.total === null}
      <p class="text-xs text-amber-800 dark:text-amber-400" data-testid="agent-nodes-cut">{t('agent.nodes.cut-notice', 'Showing the first {loaded} nodes, and there may be more. The tree, graph and filters reflect only these; the search box covers the whole memory.', { loaded: feed.nodes.length.toLocaleString() })}</p>
    {/if}
    {#if feed.cursor !== null}
      <button type="button" class="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-50 disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-800" disabled={feed.loadingMore} onclick={() => feed.more()}>
        {feed.loadingMore ? t('agent.nodes.loading-more', 'Loading more…') : t('agent.nodes.show-more', 'Show more')}
      </button>
    {/if}
    <p role="alert" class="empty:hidden text-sm text-red-600 dark:text-red-400" data-testid="agent-nodes-more-error">{#if feed.moreFailed}{t('agent.nodes.more-failed', 'Could not load more nodes. Try Show more again.')}{/if}</p>
  </div>
{/if}
</div>
