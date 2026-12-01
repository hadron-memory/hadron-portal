<!--
  hadron-portal#2837: the memory's health report. hrn:node:hadronmemory.com:specs:cor:api:280:01: the verdict is
  `ok`, skipped checks are always shown with their reason, declarations sit in
  their own section, and a capped list is stated against the true totals.
-->
<script lang="ts">
  import { onDestroy } from 'svelte';
  import { enhance } from '$app/forms';
  import type { SubmitFunction } from '@sveltejs/kit';
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  import MemoryValidationTable from './MemoryValidationTable.svelte';
  import { validationCheckLabel, type ValidationReportView } from '$lib/memory-validation';
  import { t } from '$lib/i18n/t';

  let { memoryId, report, error }: {
    memoryId: string;
    report: ValidationReportView | null;
    error: string | null;
  } = $props();

  // Pending belongs to one request and the memory that asked: this component is
  // reused on a [id] navigation, so a late result must not land on another
  // memory, nor leave its button disabled (the vector-health panel, portal#1465).
  let pending = $state.raw<{ memoryId: string } | null>(null);
  const checking = $derived(pending?.memoryId === memoryId);
  // Leaving the tab destroys this panel; kit's `update` would still hand the
  // result to whatever page is showing then.
  onDestroy(() => {
    pending = null;
  });
  const submit: SubmitFunction = () => {
    const mine = { memoryId };
    pending = mine;
    return async ({ update }) => {
      try {
        if (pending === mine && memoryId === mine.memoryId) await update({ reset: false, invalidateAll: false });
      } finally {
        if (pending === mine) pending = null;
      }
    };
  };

  const shown = $derived(error ? null : report);
  const warning = 'rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200';
</script>

<section data-testid="memory-validation" class="space-y-3">
  <h2 class="font-semibold text-zinc-900 dark:text-white">{t('memory-info.validation.heading', 'Health')}</h2>
  <p class="text-xs text-zinc-500 dark:text-zinc-400">{t('memory-info.validation.help', 'Checks every node in this memory, so it only runs when you ask.')}</p>

  <form method="POST" action="?/validate" use:enhance={submit}>
    <button type="submit" disabled={checking}
      class="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800">
      {checking ? t('memory-info.validation.checking', 'Validating...') : t('memory-info.validation.submit', 'Validate')}
    </button>
  </form>

  <!-- Always mounted and never display:none, so a refusal is announced; idle, it takes no margin. -->
  <div role="alert" data-testid="validation-error-region" class="empty:!m-0">
    {#if error}
      <div class="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-200">{error}</div>
    {/if}
  </div>

  <LiveRegion>
    {#if shown}
      <div data-testid="validation-verdict" class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <span class="rounded-full px-2 py-0.5 text-xs font-medium {shown.ok
          ? 'bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300'
          : 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300'}">
          {shown.ok ? t('memory-info.validation.healthy', 'Healthy') : t('memory-info.validation.unhealthy', 'Not healthy')}
        </span>
        <span class="text-zinc-600 dark:text-zinc-300">
          {t('memory-info.validation.summary', 'Problems: {problems} · Declarations: {declarations} · Nodes checked: {nodes}', { problems: shown.totalProblems, declarations: shown.totalDeclarations, nodes: shown.nodesChecked })}
        </span>
      </div>
    {/if}
  </LiveRegion>

  {#if shown}
    <!-- Warnings, at most one per check kind, rather than a list to browse: not a grid. -->
    {#if shown.skipped.length > 0}
      <div data-testid="validation-skipped" class="{warning} space-y-1">
        {#each shown.skipped as s (s.check)}
          <p class="break-words">{t('memory-info.validation.skipped', '{check} was not checked: {reason}', { check: validationCheckLabel(s.check), reason: s.reason })}</p>
        {/each}
      </div>
    {/if}
    {#if shown.truncated}
      <div data-testid="validation-truncated" class={warning}>
        {t('memory-info.validation.truncated', 'The list is capped: showing {problems} of {totalProblems} problems and {declarations} of {totalDeclarations} declarations.', { problems: shown.problems.length, totalProblems: shown.totalProblems, declarations: shown.declarations.length, totalDeclarations: shown.totalDeclarations })}
      </div>
    {/if}
    {#if shown.problems.length > 0}
      <div data-testid="validation-problems" class="space-y-2">
        <h3 class="text-sm font-medium text-zinc-900 dark:text-white">{t('memory-info.validation.problems', 'Problems')}</h3>
        <MemoryValidationTable rows={shown.problems} {memoryId} listKey="memory:validation-problems" searchLabel={t('memory-info.validation.problems.search', 'Search problems…')} />
      </div>
    {/if}
    {#if shown.declarations.length > 0}
      <div data-testid="validation-declarations" class="space-y-2">
        <h3 class="text-sm font-medium text-zinc-900 dark:text-white">{t('memory-info.validation.declarations', 'Declarations')}</h3>
        <p class="text-xs text-zinc-500 dark:text-zinc-400">{t('memory-info.validation.declarations.help', "Facts reported on purpose. They don't make the memory unhealthy.")}</p>
        <MemoryValidationTable rows={shown.declarations} {memoryId} listKey="memory:validation-declarations" searchLabel={t('memory-info.validation.declarations.search', 'Search declarations…')} />
      </div>
    {/if}
  {/if}
</section>
