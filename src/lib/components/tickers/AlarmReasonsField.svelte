<!--
  portal#2941 — the alarm reasons of a ticker or an Agent ticker template: a free list of
  `alarm:<event-type>` entries beside the closed reasons. The user wants to choose which alarms
  wake the subscribers.

  - No allow-list of event types and no check of the grammar or of `team.dark`: the server's
    refusal is the answer and the form shows it as it comes (hadron-server#5794; the string is
    Proposed under hrn:node:hadronmemory.com:specs:cor:agt:080:01).
  - The control posts the list as real form values plus the stored list, so the action can send
    `alarmReasons` only when the reader changed it (see $lib/tickers/alarm-reasons).
  - The parent owns the draft (`value`); this component renders it and reports changes.
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  import { t } from '$lib/i18n/t';

  let {
    formId,
    value,
    stored,
    onchange,
  }: {
    formId: string;
    /** The list as the form holds it now. */
    value: string[];
    /** The list as the server stored it: what the action compares against. */
    stored: string[];
    onchange: (next: string[]) => void;
  } = $props();

  let typed = $state('');
  let status = $state('');
  let blocked = $state('');
  let fieldsetEl = $state<HTMLFieldSetElement | null>(null);
  let inputEl = $state<HTMLInputElement | null>(null);

  // UX P2 on #2948: an entry typed but not added is not a form value, so a Save would drop it without a word.
  // A capture listener on the form refuses the submit and says why; the entry is the reader's to add or clear.
  onMount(() => {
    const form = fieldsetEl?.closest('form');
    if (!form) return;
    const guard = (e: Event) => {
      const entry = typed.trim();
      if (!entry) {
        blocked = '';
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
      blocked = t('app.tickers.write.alarm-reasons.pending', 'Add {entry} to the list or clear the field before saving.', { entry });
      inputEl?.focus();
    };
    form.addEventListener('submit', guard, true);
    return () => form.removeEventListener('submit', guard, true);
  });

  function add() {
    blocked = '';
    const entry = typed.trim();
    if (!entry) return;
    if (value.includes(entry)) {
      status = t('app.tickers.write.alarm-reasons.already', '{entry} is already in the list.', { entry });
    } else {
      onchange([...value, entry]);
      status = t('app.tickers.write.alarm-reasons.added', 'Added {entry}.', { entry });
    }
    typed = '';
  }

  function remove(entry: string) {
    onchange(value.filter((v) => v !== entry));
    status = t('app.tickers.write.alarm-reasons.removed', 'Removed {entry}.', { entry });
  }
</script>

<fieldset bind:this={fieldsetEl} class="min-w-0" aria-describedby="{formId}-alarm-reasons-help">
  <legend class="font-medium text-zinc-900 dark:text-white">{t('app.tickers.write.alarm-reasons', 'Wake on alarms')}</legend>
  <input type="hidden" name="alarmReasonsShown" value="1" />
  <input type="hidden" name="alarmReasonsWas" value={JSON.stringify(stored)} />
  {#each value as entry (entry)}<input type="hidden" name="alarmReasons" value={entry} />{/each}

  {#if value.length > 0}
    <ul class="mt-1 flex flex-wrap gap-1">
      {#each value as entry (entry)}
        <li
          data-testid="alarm-reason-chip"
          class="flex items-center gap-1 rounded bg-zinc-100 px-1.5 py-0.5 text-xs text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200"
        >
          <span class="break-all font-mono">{entry}</span>
          <button
            type="button"
            onclick={() => remove(entry)}
            aria-label={t('app.tickers.write.alarm-reasons.remove', 'Remove {entry}', { entry })}
            class="rounded px-1 pointer-coarse:min-h-11 pointer-coarse:min-w-11 text-zinc-600 hover:text-zinc-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-500 dark:text-zinc-400 dark:hover:text-white"
          >×</button>
        </li>
      {/each}
    </ul>
  {:else}
    <p class="mt-1 text-xs text-zinc-600 dark:text-zinc-400">{t('app.tickers.write.alarm-reasons.none', 'No alarm kinds.')}</p>
  {/if}

  <div class="mt-2">
    <label for="{formId}-alarm-reason-add" class="text-xs font-medium text-zinc-900 dark:text-white">{t('app.tickers.write.alarm-reasons.add-label', 'Alarm kind')}</label>
    <div class="mt-1 flex flex-wrap items-center gap-2">
      <input
        id="{formId}-alarm-reason-add"
        data-alarm-reason-add
        bind:this={inputEl}
        aria-invalid={blocked ? 'true' : undefined}
        type="text"
        autocomplete="off"
        spellcheck="false"
        placeholder="alarm:stall.not-started"
        bind:value={typed}
        oninput={() => (blocked = '')}
        onkeydown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            add();
          }
        }}
        aria-describedby="{formId}-alarm-reasons-help"
        class="block w-64 max-w-full rounded-md border border-zinc-300 bg-white px-2 py-1 font-mono text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-white"
      />
      <button type="button" onclick={add} class="rounded-md border border-zinc-300 px-2 py-1 text-xs font-medium text-zinc-900 hover:bg-zinc-50 dark:border-zinc-700 dark:text-white dark:hover:bg-zinc-800">
        {t('app.tickers.write.alarm-reasons.add', 'Add')}
      </button>
    </div>
  </div>
  <p id="{formId}-alarm-reasons-help" class="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
    {t('app.tickers.write.alarm-reasons.help', 'A subscriber is woken once for each raised alarm of a kind listed here.')}
  </p>
  {#if blocked}<p role="alert" class="mt-1 text-xs font-medium text-red-700 dark:text-red-300">{blocked}</p>{/if}
  <LiveRegion>{#if status}<p class="sr-only">{status}</p>{/if}</LiveRegion>
</fieldset>
