<!--
  portal#3064: the Agent page's Nodes tab. The page no longer loads nodes; this reads them when the tab first opens, and
  the feed (owned by the page) keeps the answer. The loading, empty and error states sit in regions that are mounted
  before their text appears.
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import MemoryBrowser from '$lib/components/MemoryBrowser.svelte';
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  import { t } from '$lib/i18n/t';
  import type { AgentNodesFeed } from '$lib/agent-nodes-feed.svelte';

  let { feed, multiMemory, writableMemoryIds, scopeMemoryIds }: {
    feed: AgentNodesFeed;
    multiMemory: boolean;
    writableMemoryIds: string[];
    scopeMemoryIds: string[];
  } = $props();

  onMount(() => { void feed.load(); });
</script>

<LiveRegion data-testid="agent-nodes-status">
  {#if feed.status === 'loading'}
    <p class="mb-3 text-sm text-zinc-500 dark:text-zinc-400">{t('agent.nodes.loading', 'Loading nodes…')}</p>
  {:else if feed.status === 'ready' && feed.nodes.length === 0}
    <p class="mb-3 text-sm text-zinc-500 dark:text-zinc-400">{t('agent.nodes.empty', 'No nodes')}</p>
  {/if}
</LiveRegion>
<p role="alert" class="mb-3 empty:m-0 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800 empty:hidden dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200" data-testid="agent-nodes-error">{#if feed.status === 'error'}{t('agent.nodes.load-failed', 'Could not load this agent’s nodes, so the list below may be incomplete. Reload to try again.')}{/if}</p>

{#if feed.status === 'ready' && feed.nodes.length > 0}
  <MemoryBrowser nodes={feed.nodes} nodesTotal={feed.total} {multiMemory} {writableMemoryIds} {scopeMemoryIds} />
  <div class="mt-3 flex items-center gap-3">
    {#if feed.cursor !== null}
      <button type="button" class="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-50 disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-800" disabled={feed.loadingMore} onclick={() => feed.more()}>
        {feed.loadingMore ? t('agent.nodes.loading-more', 'Loading…') : t('agent.nodes.show-more', 'Show more')}
      </button>
    {/if}
    <p role="alert" class="empty:hidden text-sm text-red-600 dark:text-red-400" data-testid="agent-nodes-more-error">{#if feed.moreFailed}{t('agent.nodes.more-failed', 'Could not load more nodes. Try Show more again.')}{/if}</p>
  </div>
{/if}
