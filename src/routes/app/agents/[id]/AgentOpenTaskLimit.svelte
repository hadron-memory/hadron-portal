<script lang="ts">
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  // portal#2925 (hadron-server#5769, hrn:node:hadronmemory.com:specs:cor:agt:060:05): the user wants to say how many open tasks one of this agent's workers
  // may hold before the platform gives it no more. Only openTaskLimit is sent (omitted means unchanged on the server). The
  // server's updateAgent gate decides who may and its BAD_USER_INPUT is the authority on the number; this shows both as they
  // come back and keeps an obviously wrong value off the wire.
  import { enhance } from '$app/forms';
  import { beginWrite, clearRecovery, failWrite, isUncertainResult, recoveryOf, settleWriteOutcome } from '$lib/write-recovery.svelte';
  import type { SubmitFunction } from '@sveltejs/kit';
  import { t } from '$lib/i18n/t';
  import { parseOpenTaskLimit } from './open-task-limit';

  let { limit, agentId }: { limit: number; agentId: string } = $props();

  // The typed text is kept only while it differs from the saved value, so a reused component follows the loader again after
  // a save or a navigation.
  let draft = $state<string | null>(null);
  // See AgentLifecycle: a committed write with an unconfirmed reload is kept per Agent, outside this control's lifetime.
  const recovery = $derived(recoveryOf(`open-task-limit:${agentId}`));
  const locked = $derived(recovery !== undefined);
  const text = $derived(recovery?.value ?? draft ?? String(limit));
  const parsed = $derived(parseOpenTaskLimit(text));
  // The mutation sends a number, so "003" over a saved 3 is no change; text that is not a number counts as one, to show its reason.
  const changed = $derived(parsed.ok ? parsed.value !== limit : text.trim() !== String(limit));
  let saving = $state(false);
  let feedback = $state<{ kind: 'ok' | 'error'; text: string } | null>(null);
  // The reason a typed value is refused shows as soon as it is a change; the server's text shows after a save.
  const reason = $derived(changed && !parsed.ok ? parsed.reason : feedback?.kind === 'error' ? feedback.text : null);
  let seenAgent: string | undefined;
  let seeded = false;
  let gen = 0;
  $effect.pre(() => {
    const id = agentId;
    if (!seeded) { seeded = true; seenAgent = id; return; }
    if (id === seenAgent) return;
    seenAgent = id;
    gen++;
    draft = null;
    saving = false;
    feedback = null;
  });
  $effect(() => {
    if (recovery?.phase === 'stale' && String(limit) === recovery.value) clearRecovery(`open-task-limit:${agentId}`);
  });

  const failed = t('agent.open-task-limit.error.failed', 'Not saved. Try again.');
  const submit: SubmitFunction = ({ formData, cancel }) => {
    const mine = gen;
    const agent = agentId;
    const check = parseOpenTaskLimit(formData.get('openTaskLimit'));
    // A value the server would refuse is not sent: the reason is already shown beside the field.
    if (!check.ok) { cancel(); return; }
    const written = String(check.value);
    const token = beginWrite(`open-task-limit:${agent}`, written);
    saving = true;
    feedback = null;
    return async ({ result }) => {
      // A refusal or a GraphQL error response did not commit. No answer at all leaves the outcome unknown: keep the lock and check.
      const uncertain = isUncertainResult(result);
      if (result.type === 'success' || uncertain) {
        if (mine === gen) {
          saving = false;
          draft = null;
          feedback = uncertain ? null : { kind: 'ok', text: t('agent.open-task-limit.saved', 'Saved.') };
        }
        await settleWriteOutcome(`open-task-limit:${agent}`, token, written, mine === gen, () => (agentId === agent ? String(limit) : undefined), uncertain);
        return;
      }
      failWrite(`open-task-limit:${agent}`, token);
      if (mine !== gen) return;
      saving = false;
      feedback = { kind: 'error', text: result.type === 'failure' ? String((result.data as { openTaskLimitError?: string } | undefined)?.openTaskLimitError ?? failed) : failed };
    };
  };
</script>

<section class="max-w-lg" aria-labelledby="openTaskLimitHeading">
  <h2 id="openTaskLimitHeading" class="mb-2 font-semibold text-zinc-900 dark:text-white">{t('agent.open-task-limit.heading', 'Open task limit')}</h2>
  <form method="POST" action="?/updateOpenTaskLimit" use:enhance={submit} novalidate
    class="space-y-3 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
    <div class="space-y-1">
      <input type="number" inputmode="numeric" name="openTaskLimit" min="1" max="100" step="1"
        aria-labelledby="openTaskLimitHeading" aria-describedby={reason ? 'openTaskLimitHelp openTaskLimitError' : 'openTaskLimitHelp'}
        aria-invalid={reason ? 'true' : undefined} disabled={saving || locked} value={text}
        oninput={(e) => { draft = e.currentTarget.value; feedback = null; }}
        class="w-28 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-white" />
      <p id="openTaskLimitHelp" class="text-sm text-zinc-500">
        {t('agent.open-task-limit.help', 'How many open tasks one of this agent’s workers may hold before the platform gives it no more. At 1, a worker that holds a task is given no other. Lowering it takes no task away.')}
      </p>
    </div>
    <p id="openTaskLimitError" role="alert" class="text-sm text-red-600 dark:text-red-400" hidden={!reason}>{reason ?? ''}</p>
    <LiveRegion>
      {#if feedback?.kind === 'ok'}
        <p class="text-sm text-emerald-600 dark:text-emerald-400">{feedback.text}</p>
      {/if}
    </LiveRegion>
    <LiveRegion>
      {#if recovery?.uncertain && recovery.phase !== 'stale'}
        <p class="text-sm text-zinc-500">{t('agent.open-task-limit.unconfirmed', 'Couldn’t confirm the save; checking…')}</p>
      {/if}
    </LiveRegion>
    {#if recovery?.phase === 'stale'}
      <div role="alert" class="space-y-2 text-sm text-red-600 dark:text-red-400">
        <p>{recovery.uncertain
          ? t('agent.open-task-limit.stale-unconfirmed', 'Couldn’t confirm the save, and this page could not reload. Reload the page before relying on what it shows.')
          : t('agent.open-task-limit.stale', 'Saved, but this page could not reload and may be out of date. Reload the page before relying on what it shows.')}</p>
        <button type="button" onclick={() => location.reload()} class="rounded-lg border border-zinc-300 px-3 py-1 text-sm text-zinc-700 dark:border-zinc-700 dark:text-zinc-200">{t('agent.open-task-limit.reload', 'Reload')}</button>
      </div>
    {/if}
    <button type="submit" disabled={saving || locked || !changed || !parsed.ok} class="rounded-lg bg-amber-500 px-4 py-2 text-sm font-medium text-white hover:bg-amber-600 disabled:opacity-50">
      {saving ? t('agent.open-task-limit.saving', 'Saving…') : t('agent.open-task-limit.save', 'Save')}
    </button>
  </form>
</section>
