<!--
  portal#1949 — the App's events, newest first, one server page at a time. Every row the server returned is
  shown: there is no search box and no filtering here; "Kind" asks the server again. A linked event is marked
  and scrolled into view among its neighbours.
-->
<script lang="ts">
  import { tick, untrack } from 'svelte';
  import { goto } from '$app/navigation';
  import DataTable from '$lib/components/table/DataTable.svelte';
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  import Urn from '$lib/components/Urn.svelte';
  import PartyLabel from '$lib/components/agent-tasks/PartyLabel.svelte';
  import { createSvelteTable } from '$lib/table/createSvelteTable.svelte';
  import type { PortalColumnDef } from '$lib/table/features';
  import { alarmRuleName, eventActor, eventSentence, isAlarm } from '$lib/agent-tasks/events';
  import { taskHref } from '$lib/agent-tasks/handle';
  import { fmtRunTime } from '$lib/flow/runs';
  import { ACTIVITY_KINDS, EVENT_NOT_FOUND, type ActivityEvent, type ActivityKind, type ActivityView } from '$lib/activity/types';
  import { t } from '$lib/i18n/t';
  import { activityStrings } from '$lib/i18n/activity-strings';

  let { view, appId }: { view: ActivityView; appId: string } = $props();

  const basePath = $derived(`/app/apps/${appId}`);
  const href = (extra: Record<string, string> = {}) => `${basePath}?${new URLSearchParams({ tab: 'events', ...extra })}`;
  const filterParam = $derived<Record<string, string>>(view.kind === 'ok' && view.filter !== 'all' ? { kind: view.filter } : {});

  const kindLabels: Record<ActivityKind, string> = {
    all: t('app.activity.kind.all', 'All events'),
    tasks: t('app.activity.kind.tasks', 'Tasks'),
    alarms: t('app.activity.kind.alarms', 'Alarms'),
    availability: t('app.activity.kind.availability', 'Availability'),
    assignment: t('app.activity.kind.assignment', 'Assignment'),
    hosts: t('app.activity.kind.hosts', 'Hosts'),
    questions: t('app.activity.kind.questions', 'Questions'),
    app: t('app.activity.kind.app', 'App'),
  };

  const columns: PortalColumnDef<ActivityEvent>[] = [
    { id: 'when', accessorFn: (e) => e.createdAt, header: t('app.activity.when', 'When'), size: 170, enableHiding: false, enableSorting: false },
    { id: 'event', accessorFn: (e) => e.type, header: t('app.activity.event', 'Event'), size: 380, enableHiding: false, enableSorting: false },
    { id: 'task', accessorFn: (e) => e.taskHandle ?? '', header: t('app.activity.task', 'Task'), size: 140, enableSorting: false },
    { id: 'urn', accessorFn: (e) => e.urn ?? '', header: t('app.activity.urn', 'URN'), size: 280, enableSorting: false },
  ];
  const table = createSvelteTable<ActivityEvent>({
    get data() { return view.kind === 'ok' ? view.events : []; }, columns, getRowId: (e) => e.id,
    initialState: { pagination: { pageIndex: 0, pageSize: 200 } },
  });
  const selectedId = $derived(view.kind === 'ok' ? view.selectedId : null);

  // portal#3019: the region speaks a CHANGE (a kind picked, a page stepped), never the tab's own first load, which
  // the reader just asked for and can already see. The view this panel mounted with is the one that stays silent.
    // The view's identity is what the reader would notice changing: kind, the page's first event, how many. A reload of
  // the same data is not a change, and two pages of one size still differ by their first event.
  const signature = (v: ActivityView) => (v.kind === 'ok' ? `${v.filter}|${v.events[0]?.id ?? ''}|${v.events.length}` : v.kind);
  const mountedSignature = untrack(() => signature(view));
  const currentSignature = $derived(signature(view));
  // Sticky: once the view has differed from the mounted one, the panel keeps announcing, so going back to the
  // mounted view is a change the reader hears too (#3023 delta P2).
  let changed = $state(false);
  $effect.pre(() => { if (currentSignature !== mountedSignature) changed = true; });
  const announce = $derived(changed);

  // portal#3027: each visible message is one const, read by both the <p> and the live region, so they cannot drift.
  const notFoundMessage = t('app.activity.event-not-found', EVENT_NOT_FOUND);
  const hiddenMessage = t('app.activity.hidden', 'You don’t have access to this App’s activity.');
  const failedMessage = t('app.activity.failed', 'Activity could not be loaded; try again in a moment.');
  const spoken = $derived(
    view.kind === 'ok' ? activityStrings.shown(kindLabels[view.filter], view.events.length)
    : view.kind === 'event-not-found' ? notFoundMessage
    : view.kind === 'hidden' ? hiddenMessage
    : failedMessage,
  );

  let root = $state<HTMLElement>();
  $effect(() => {
    if (!selectedId) return;
    void tick().then(() => root?.querySelector('[aria-current="true"]')?.scrollIntoView?.({ block: 'center' }));
  });

  const link = 'inline-flex min-h-11 items-center text-sm font-medium text-indigo-600 underline dark:text-indigo-300';
  const muted = 'text-sm text-zinc-500 dark:text-zinc-400';
</script>

<div class="space-y-3" bind:this={root}>
  <LiveRegion class="sr-only">{#if announce}{#key currentSignature}{spoken}{/key}{/if}</LiveRegion>
  {#if view.kind === 'event-not-found'}
    <p class={muted}>{notFoundMessage}</p>
    <a class={link} href={href()}>{t('app.activity.newest', 'Show the newest events')}</a>
  {:else if view.kind === 'hidden'}
    <p class={muted}>{hiddenMessage}</p>
  {:else if view.kind === 'failed'}
    <p class={muted}>{failedMessage}</p>
  {:else}
    <label class="flex items-center gap-2 text-sm">
      {t('app.activity.kind', 'Kind')}
      <select
        class="min-h-11 rounded-lg border border-zinc-300 bg-white px-3 text-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
        value={view.filter}
        onchange={(e) => { const kind = e.currentTarget.value; void goto(href(kind === 'all' ? {} : { kind }), { keepFocus: true, noScroll: true }); }}
      >
        {#each ACTIVITY_KINDS as kind (kind)}<option value={kind}>{kindLabels[kind]}</option>{/each}
      </select>
    </label>
    {#if view.events.length === 0}
      <p class={muted}>
        {view.filter === 'all' ? t('app.activity.empty', 'No events to show.') : t('app.activity.empty-kind', 'No events to show for {kind}.', { kind: kindLabels[view.filter] })}
      </p>
    {:else}
      <DataTable
        {table} listKey="apps:activity:events" showSearch={false} searchPlaceholder="" searchAriaLabel="" showFooter={false}
        rowClass={(e) => (e.id === selectedId ? 'bg-indigo-50! outline-2 -outline-offset-2 outline-indigo-500 dark:bg-indigo-950!' : '')}
        rowAttrs={(e) => ({ 'data-event': e.id, 'aria-current': e.id === selectedId ? 'true' : undefined })}
      >
        {#snippet cell(cell, e)}
          {#if cell.column.id === 'when'}
            <time class="whitespace-nowrap text-xs" datetime={e.createdAt}>{fmtRunTime(e.createdAt)}</time>
          {:else if cell.column.id === 'event'}
            {@const actor = eventActor(e)}
            {@const alarm = isAlarm(e)}
            {@const sentence = alarm ? null : eventSentence(e)}
            <div class="whitespace-normal break-words">
              {#if alarm}
                <span class="font-semibold text-red-700 dark:text-red-300">{t('app.tasks.history.alarm', 'Alarm')}</span>
                {alarmRuleName(e.type)}
                {#if e.subjectWorker}<PartyLabel party={e.subjectWorker} showUrn={false} />{/if}
              {:else}
                {#if actor.kind === 'party'}<PartyLabel party={actor.party} showUrn={false} />
                {:else if actor.kind === 'run'}<a class="text-indigo-600 underline dark:text-indigo-300" href="{basePath}/runs/{actor.runId}">{t('app.tasks.history.run', 'Run {id}', { id: actor.runId.slice(0, 8) })}</a>
                {:else}<span class="font-medium">{t('app.activity.platform-actor', 'Hadron')}</span>{/if}
                {#if sentence?.known}
                  <span>{sentence.text}</span>
                  {#if sentence.detail}<span class={muted}>{sentence.detail}</span>{/if}
                {/if}
              {/if}
              {#if !alarm && !sentence?.known}<code class="block text-xs text-zinc-500 dark:text-zinc-400">{e.type}</code>{/if}
            </div>
          {:else if cell.column.id === 'task'}
            {#if e.taskId}<a class="font-mono text-indigo-600 underline dark:text-indigo-300" href={taskHref(basePath, { id: e.taskId, handle: e.taskHandle })}>{e.taskHandle ?? e.taskId.slice(0, 8)}</a>{/if}
          {:else if e.urn}
            <Urn value={e.urn} />
          {/if}
        {/snippet}
      </DataTable>
    {/if}
    <nav class="flex flex-wrap gap-4" aria-label={t('app.activity.pages', 'Event pages')}>
      {#if view.paged}<a class={link} href={href(filterParam)}>{t('app.activity.newest', 'Show the newest events')}</a>{/if}
      {#if view.newer}<a class={link} href={href({ ...filterParam, evAfter: view.newer })}>{t('app.activity.newer', 'Newer events')}</a>{/if}
      {#if view.older}<a class={link} href={href({ ...filterParam, evBefore: view.older })}>{t('app.activity.older', 'Older events')}</a>{/if}
    </nav>
  {/if}
</div>
