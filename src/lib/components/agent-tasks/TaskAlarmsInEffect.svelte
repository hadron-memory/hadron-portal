<!--
  portal#3092 — the alarms in effect on one task, above its history (Peter's UX decision on the issue).

  The server decides what is in effect (hrn:node:hadronmemory.com:specs:cor:agt:050:20: unacknowledged, escalation not
  stopped) and every App participant reads it (hrn:node:hadronmemory.com:specs:cor:agt:050:21). This block lists what it was given:
    - none in effect: nothing at all, no heading and no "none" line;
    - each row names the alarm type, the worker it concerns (name, URN beneath) and when it was raised;
    - an alarm that left effect is simply absent. Nothing here says acknowledged or resolved: only
      `acknowledgedAt` means acknowledged, and an alarm in effect has none;
    - `hasMore`: the read was cut at its bound, and the block says there are more;
    - a failed read says so with a retry, never nothing, which would read as "no alarms".
-->
<script lang="ts">
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  import { fmtRunTime } from '$lib/flow/runs';
  import { t } from '$lib/i18n/t';
  import { alarmRuleName } from '$lib/agent-tasks/events';
  import type { AgentAlarm, TaskRead } from '$lib/agent-tasks/types';
  import PartyLabel from './PartyLabel.svelte';

  let { read, onretry }: { read: TaskRead<{ alarms: AgentAlarm[]; hasMore: boolean }>; onretry: () => void } = $props();
</script>

{#if read.kind === 'ok' && read.value.alarms.length > 0}
  <section class="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900" aria-labelledby="alarms-in-effect-heading" data-testid="alarms-in-effect">
    <h2 id="alarms-in-effect-heading" class="mb-2 text-sm font-semibold text-zinc-900 dark:text-white">{t('app.tasks.alarms-in-effect', 'Alarms in effect')}</h2>
    <ul class="divide-y divide-zinc-200 dark:divide-zinc-800">
      {#each read.value.alarms as alarm (alarm.id)}
        <li class="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-2 first:pt-0 last:pb-0">
          <div class="min-w-0">
            <p class="text-sm font-medium text-amber-800 dark:text-amber-300">{alarmRuleName(alarm.type)}</p>
            {#if alarm.subjectWorker}<div class="pt-0.5 text-sm"><PartyLabel party={alarm.subjectWorker} /></div>{/if}
          </div>
          <p class="text-xs text-zinc-500 dark:text-zinc-400">{t('app.tasks.alarms-in-effect.raised', 'Raised {time}', { time: fmtRunTime(alarm.createdAt) })}</p>
        </li>
      {/each}
    </ul>
    {#if read.value.hasMore}
      <p class="mt-2 text-xs text-amber-800 dark:text-amber-300">{t('app.tasks.alarms-in-effect.more', 'More alarms are in effect than shown.')}</p>
    {/if}
  </section>
{:else if read.kind === 'failed'}
  <div role="alert" class="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
    {t('app.tasks.alarms-in-effect.failed', 'Couldn’t load the alarms in effect.')}
    <button type="button" onclick={onretry} class="ml-2 font-medium underline">{t('app.tasks.retry', 'Try again')}</button>
  </div>
{/if}
