<!--
  hadron-portal#2837: checks this node against the memory's schema, on click
  (validateMemory, kind SCHEMA). Not NodeValidationBadge, which is advisory content
  validation. "No violation" is said only when the check ran and listed everything
  that could be this node's (hrn:node:hadronmemory.com:specs:cor:api:280:01).
  The result is held here, not in the page's `form`, which the page's other actions use.
-->
<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { applyAction, enhance } from '$app/forms';
  import type { SubmitFunction } from '@sveltejs/kit';
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  import { t } from '$lib/i18n/t';
  import { validationCheckLabel, type NodeConformance } from '$lib/memory-validation';

  /** The revision on screen: the check answers only while the saved node is still at it. */
  let { revision }: { revision: number | null | undefined } = $props();

  // Before hydration the form would post natively and the answer would be lost.
  let ready = $state(false);
  onMount(() => {
    ready = true;
  });
  let checking = $state(false);
  let result = $state.raw<NodeConformance | null>(null);
  let error = $state<string | null>(null);
  // The page remounts this per node revision, so a late answer finds it gone.
  let gone = false;
  onDestroy(() => {
    gone = true;
  });

  const submit: SubmitFunction = () => {
    checking = true;
    result = null;
    error = null;
    return async ({ result: answer }) => {
      if (gone) return;
      checking = false;
      if (answer.type === 'redirect') {
        await applyAction(answer);
      } else if (answer.type === 'success' && answer.data?.schemaConformance) {
        result = answer.data.schemaConformance as NodeConformance;
      } else {
        const said = answer.type === 'failure' ? answer.data?.schemaError : null;
        error = typeof said === 'string' ? said : t('node.schema.unavailable', "Schema conformance couldn't be checked.");
      }
    };
  };

  const note = 'break-words text-zinc-500 dark:text-zinc-400';
</script>

<div class="mt-1 min-w-0 text-xs">
  <form method="POST" action="?/checkSchema" use:enhance={submit}>
    <input type="hidden" name="revision" value={revision} />
    <button type="submit" disabled={!ready || checking || !revision}
      class="rounded-md border border-zinc-300 px-3 py-1 text-xs text-zinc-600 hover:bg-zinc-100 disabled:opacity-50 pointer-coarse:min-h-11 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800">
      {checking ? t('node.schema.checking', 'Checking...') : t('node.schema.check', 'Check schema')}
    </button>
  </form>
  <LiveRegion class="mt-1">
    {#if error}
      <p data-testid="node-schema-unchecked" class="break-words text-red-700 dark:text-red-300">{error}</p>
    {:else if result}
      {#each result.violations as detail, i (i)}
        <div class="flex min-w-0">
          <span data-testid="node-schema-violation" class="min-w-0 max-w-full break-words rounded-lg bg-red-50 px-2 py-0.5 text-red-700 dark:bg-red-950 dark:text-red-300">
            <span class="font-medium">{validationCheckLabel('SCHEMA')}:</span> {detail}
          </span>
        </div>
      {/each}
      {#if result.skipped}
        <p data-testid="node-schema-unchecked" class={note}>{t('node.schema.skipped', 'The schema check did not run: {reason}', { reason: result.skipped })}</p>
      {:else if result.capped}
        <p data-testid="node-schema-unchecked" class={note}>{t('node.schema.capped', 'Schema check incomplete: only {shown} of {total} problems were listed, so this node may have a violation not shown.', { shown: result.capped.shown, total: result.capped.total })}</p>
      {:else if result.violations.length === 0}
        <p data-testid="node-schema-clean" class={note}>{t('node.schema.clean', 'No schema violation found.')}</p>
      {/if}
    {/if}
  </LiveRegion>
</div>
