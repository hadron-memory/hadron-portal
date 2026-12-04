<!--
  portal#2964 (hadron-server#5971): the end-condition boxes shared by Edit details and the New task page (plain create
  and clone), under the wording the task's facts use. The caller posts the base, where it has one. A held value this
  build does not know keeps its own box, so saving never drops it unseen.
-->
<script lang="ts">
  import { t } from '$lib/i18n/t';
  import { END_CONDITIONS, endConditionHelp, endConditionLabel } from '$lib/agent-tasks/end-conditions';
  import type { TaskEndCondition } from '$lib/agent-tasks/types';

  let {
    value = $bindable([]),
    held = [],
    idPrefix,
  }: {
    value?: TaskEndCondition[];
    /** What the task or clone source already states. */
    held?: TaskEndCondition[];
    idPrefix: string;
  } = $props();

  const options = $derived([...new Set([...END_CONDITIONS, ...held])]);
</script>

<fieldset class="space-y-2">
  <legend class="text-sm font-medium text-zinc-800 dark:text-zinc-200">{t('app.tasks.fact.end-conditions', 'Finishes only when')}</legend>
  {#each options as c (c)}
    <div>
      <label class="flex items-start gap-2 text-sm text-zinc-800 dark:text-zinc-200">
        <input type="checkbox" name="endConditions" value={c} bind:group={value} checked={value.includes(c)}
          aria-describedby={endConditionHelp(c) ? `${idPrefix}-end-${c}-help` : undefined} class="mt-0.5" />
        {endConditionLabel(c)}
      </label>
      {#if endConditionHelp(c)}
        <p id="{idPrefix}-end-{c}-help" class="ml-6 text-xs text-zinc-500 dark:text-zinc-400">{endConditionHelp(c)}</p>
      {/if}
    </div>
  {/each}
</fieldset>
