<!--
  hadron-portal#2837: this node's schema-conformance findings (validateMemory,
  kind SCHEMA). Not NodeValidationBadge, which is advisory content validation.
  Nothing renders for a node with no finding; a check that could not answer says
  so, because silence would read as "conforms" (hrn:node:hadronmemory.com:specs:cor:api:280:01).
-->
<script lang="ts">
  import { t } from '$lib/i18n/t';
  import { validationCheckLabel, type NodeConformance } from '$lib/memory-validation';

  let { result }: { result?: Promise<NodeConformance> | null } = $props();

  const note = 'text-zinc-500 dark:text-zinc-400';
</script>

{#if result}
  {#await result then c}
    {#if !c.reportAvailable}
      <p data-testid="node-schema-unchecked" class="mt-1 text-xs {note}">{t('node.schema.unavailable', "Schema conformance couldn't be checked.")}</p>
    {:else}
      {#each c.violations as detail, i (i)}
        <div class="mt-1 flex min-w-0 text-xs">
          <span data-testid="node-schema-violation" class="min-w-0 max-w-full break-words rounded-lg bg-red-50 px-2 py-0.5 text-red-700 dark:bg-red-950 dark:text-red-300">
            <span class="font-medium">{validationCheckLabel('SCHEMA')}:</span> {detail}
          </span>
        </div>
      {/each}
      {#if c.skipped}
        <p data-testid="node-schema-unchecked" class="mt-1 break-words text-xs {note}">{t('node.schema.skipped', 'The schema check did not run: {reason}', { reason: c.skipped })}</p>
      {:else if c.capped}
        <p data-testid="node-schema-unchecked" class="mt-1 text-xs {note}">{t('node.schema.capped', 'Schema check incomplete: only {shown} of {total} problems were listed, so this node may have a violation not shown.', { shown: c.capped.shown, total: c.capped.total })}</p>
      {/if}
    {/if}
  {/await}
{/if}
