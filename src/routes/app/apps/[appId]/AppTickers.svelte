<script lang="ts">
  import DataTable from '$lib/components/table/DataTable.svelte';
  import Urn from '$lib/components/Urn.svelte';
  import TickersNotParticipant from '$lib/components/tickers/TickersNotParticipant.svelte';
  import TickerForm from '$lib/components/tickers/TickerForm.svelte';
  import TickerSettingsPanel from '$lib/components/tickers/TickerSettingsPanel.svelte';
  import DeliverySettingsPanel from '$lib/components/tickers/DeliverySettingsPanel.svelte';
  import { createSvelteTable } from '$lib/table/createSvelteTable.svelte';
  import { makeGlobalFilterFn } from '$lib/table/global-filter';
  import type { PortalColumnDef } from '$lib/table/features';
  import { fmtRunTime, parseApiDate } from '$lib/flow/runs';
  import { alarmReasonList, cadenceText, isKnownReason, isWellFormedReasons, noVisibleChannelsText, noReasonsText, quietHoursSummary, reasonHelp, reasonLabel, reasonsSearchText, reasonsUnavailableText, relativeTime, tickerSearchText, tickerStateLabel, unrecognisedReasonText } from '$lib/tickers/format';
  import type { TickerListRow } from '$lib/tickers/types';
  import { t } from '$lib/i18n/t';
  import type { loadTickersPanel } from './tickers-panel';

  /**
   * portal#1099 — the App's tickers (design §3.1), as the body of a Settings section. The list is a read; the writes
   * are the Delivery settings (portal#1141 slice A, hadron-server S9) and New ticker (portal#1151, S7b), posted to the
   * App page's own `setDeliverySettings` and `createTicker` actions. Edit and Delete live on the ticker's own page;
   * Subscribe is not in the portal yet. After a write the section reads its own slice again through the tab endpoint.
   */
  type Panel = NonNullable<Awaited<ReturnType<typeof loadTickersPanel>>>;
  let { appId, panel: initial }: { appId: string; panel: Panel } = $props();

  // The panel shown: what the page last handed over, until a re-read of this section replaces it.
  let reread = $state.raw<{ against: Panel; panel: Panel } | null>(null);
  const data = $derived(reread && reread.against === initial ? reread.panel : initial);
  let readSeq = 0;
  /** Reads the section's slice again. A failed read keeps what is shown; an answer older than one already taken is dropped. */
  async function reload(): Promise<void> {
    const mine = ++readSeq;
    const against = initial;
    const res = await fetch(`${basePath}/tab?tab=tickers`, { headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`tickers re-read ${res.status}`);
    const next = (await res.json()) as { tickersPanel?: Panel | null };
    if (next.tickersPanel && mine === readSeq) reread = { against, panel: next.tickersPanel };
  }

  const basePath = $derived(`/app/apps/${appId}`);
  // The action URLs name the section: without JavaScript the answer renders the page, and it must open the section.
  const actionUrl = (name: string) => `${basePath}?tab=settings&section=tickers&/${name}`;
  const tickers = $derived(data.tickers);
  const liveCap = $derived(data.settings.kind === 'ok' ? data.settings.value.liveCap : null);
  // Relative times are computed against the load, so the page needs no polling;
  // the absolute time stays in each <time>'s title and datetime.
  const now = $derived(Date.parse(data.loadedAt));

  interface Row {
    ticker: TickerListRow;
    name: string;
    stateText: string;
    cadence: number;
    quiet: string;
    reasonsText: string;
    channelsText: string;
    subscriberCount: number;
    nextMs: number;
    lastMs: number;
    createdMs: number;
    ownerText: string;
  }

  const ms = (s: string | null | undefined) => parseApiDate(s)?.getTime() ?? 0;
  const stateLabel = tickerStateLabel;
  // Anne's P2 on #1136: [] is also the server's answer when every named
  // channel is hidden from this reader, so it never reads as unrestricted.
  const channelsText = (tk: TickerListRow) =>
    tk.channels.length === 0 ? noVisibleChannelsText() : tk.channels.map((c) => c.name).join(', ');
  const subscribersText = (tk: TickerListRow) =>
    tk.subscribers.hasNextPage
      ? t('app.tickers.subscribers.more', '{n}+', { n: data.subscriberCountPage })
      : String(tk.subscribers.items.length);

  const rows = $derived<Row[]>(
    tickers.kind === 'ok'
      ? tickers.value.map((tk) => ({
          ticker: tk,
          // Search reaches what the row shows: name, URN, state, Mentions only (Anne's P3).
          name: tickerSearchText(tk),
          stateText: stateLabel(tk.enabled),
          cadence: tk.cadenceSeconds,
          quiet: quietHoursSummary(tk.quietHours),
          reasonsText: reasonsSearchText(tk.reasons, tk.alarmReasons),
          channelsText: channelsText(tk),
          subscriberCount: tk.subscribers.hasNextPage ? Number.MAX_SAFE_INTEGER : tk.subscribers.items.length,
          // A disabled ticker has no next tick; it sorts last, not first.
          nextMs: tk.nextTickAt ? ms(tk.nextTickAt) : Number.MAX_SAFE_INTEGER,
          lastMs: ms(tk.lastTickAt),
          createdMs: ms(tk.createdAt),
          ownerText: tk.owner?.name ?? '',
        }))
      : [],
  );

  let globalFilter = $state('');
  // §8: at 390px the grid keeps Ticker, State and Every on screen, so the first
  // three columns share the 308px phone column (132 + 92 + 100 asks for 324, so the
  // name column gives way); the name truncates and the rest scroll. scripts/test-tickers-layout.mjs checks that outcome at 390px; the sizes themselves are not pinned there.
  const columns: PortalColumnDef<Row>[] = [
    { id: 'name', accessorFn: (r) => r.name, header: t('app.tickers.col.ticker', 'Ticker'), enableHiding: false, size: 132 },
    { id: 'state', accessorFn: (r) => r.stateText, header: t('app.tickers.col.state', 'State'), size: 92 },
    { id: 'cadence', accessorFn: (r) => r.cadence, header: t('app.tickers.col.every', 'Every'), size: 100 },
    { id: 'quiet', accessorFn: (r) => r.quiet, header: t('app.tickers.col.quiet', 'Quiet hours'), size: 228 },
    { id: 'reasons', accessorFn: (r) => r.reasonsText, header: t('app.tickers.col.reasons', 'Wakes when'), size: 188 },
    { id: 'channels', accessorFn: (r) => r.channelsText, header: t('app.tickers.col.counts', 'Counts'), size: 240 },
    { id: 'subscribers', accessorFn: (r) => r.subscriberCount, header: t('app.tickers.col.subscribers', 'Subscribers'), enableGlobalFilter: false, size: 120 },
    { id: 'next', accessorFn: (r) => r.nextMs, header: t('app.tickers.col.next', 'Next tick'), size: 150 },
    { id: 'owner', accessorFn: (r) => r.ownerText, header: t('app.tickers.col.owner', 'Owner'), size: 200 },
    { id: 'last', accessorFn: (r) => r.lastMs, header: t('app.tickers.col.last', 'Last tick'), size: 150 },
    { id: 'created', accessorFn: (r) => r.createdMs, header: t('app.tickers.col.created', 'Created'), size: 170 },
  ];
  const fmtCadence = (v: unknown) => (typeof v === 'number' ? cadenceText(v) : '');
  const fmtMs = (v: unknown) => (typeof v === 'number' && v > 0 && v < Number.MAX_SAFE_INTEGER ? fmtRunTime(String(v)) : '');
  const table = createSvelteTable<Row>({
    get data() { return rows; },
    columns,
    enableMultiSort: false,
    enableColumnResizing: true,
    columnResizeMode: 'onChange',
    state: { get globalFilter() { return globalFilter; } },
    onGlobalFilterChange: (u) => { globalFilter = typeof u === 'function' ? u(globalFilter) : u; },
    // Numbers sort as numbers but search by what the cell shows (#820).
    globalFilterFn: makeGlobalFilterFn<Row>({ cadence: fmtCadence, next: fmtMs, last: fmtMs, created: fmtMs }),
    initialState: {
      pagination: { pageIndex: 0, pageSize: 20 },
      sorting: [{ id: 'next', desc: false }],
      columnVisibility: { last: false, created: false },
    },
  });

  let refreshing = $state(false);
  let refreshFailed = $state(false);
  async function refresh() {
    refreshing = true;
    refreshFailed = false;
    try {
      await reload();
    } catch {
      refreshFailed = true;
    } finally {
      refreshing = false;
    }
  }
  // The forms run this right after a write that SUCCEEDED. A failed re-read must not throw out of their submit
  // handler (the write would then go unreported and the draft stay to be sent again): it only says the list is stale.
  async function reloadAfterWrite() {
    refreshFailed = false;
    try {
      await reload();
    } catch {
      refreshFailed = true;
    }
  }
</script>

<div class="space-y-4">
  <p class="text-sm text-zinc-600 dark:text-zinc-400">
    {t('app.tickers.intro', 'A ticker sends a message to an agent at regular intervals. Agents can subscribe to tickers. You can use a ticker to have the agent do some work every so often, or to check the team channel for new messages.')}
  </p>

  {#if tickers.kind === 'not-participant'}
    <TickersNotParticipant impersonating={data.impersonating} />
  {:else}
    <div class="flex flex-wrap items-center justify-between gap-2">
      <p class="text-sm font-medium text-zinc-700 dark:text-zinc-300" data-testid="ticker-count">
        {#if tickers.kind === 'ok'}
          {#if liveCap != null}
            {t('app.tickers.count', '{n} of {cap} tickers', { n: tickers.value.length, cap: liveCap })}
          {:else}
            {t('app.tickers.count-nocap', '{n} tickers', { n: tickers.value.length })}
          {/if}
        {/if}
        {#if tickers.kind === 'ok' && liveCap != null && tickers.value.length >= liveCap}
          <span class="mt-0.5 block text-xs font-normal text-amber-800 dark:text-amber-300" data-testid="ticker-cap-reached">{t('app.tickers.cap-reached', 'You have reached the limit of {cap} tickers. A new ticker is refused until you delete one.', { cap: liveCap })}</span>
        {/if}
      </p>
      <div class="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
        {#if refreshFailed}<span role="alert" class="text-red-700 dark:text-red-400">{t('app.tickers.refresh-failed', 'Couldn’t refresh.')}</span>{/if}
        <span>{t('app.tickers.updated-at', 'Updated {time}', { time: fmtRunTime(data.loadedAt) })}</span>
        <button
          type="button"
          onclick={refresh}
          disabled={refreshing}
          class="rounded-md border border-zinc-300 px-2 py-1 font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
        >{t('app.tickers.refresh', 'Refresh')}</button>
      </div>
    </div>

    {#if tickers.kind === 'failed'}
      <div role="alert" class="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
        {t('app.tickers.load-failed', 'Couldn’t load tickers.')}
        <button type="button" onclick={refresh} class="ml-2 py-1 font-medium underline">{t('app.tickers.retry', 'Try again')}</button>
      </div>
    {:else if rows.length === 0}
      <!-- §7: the state everyone meets first. It must not claim a ticker wakes anyone today. -->
      <div class="space-y-2 rounded-xl border border-dashed border-zinc-300 bg-zinc-50 p-6 text-sm text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900/50 dark:text-zinc-300" data-testid="tickers-empty">
        <p>
          <span class="font-medium text-zinc-900 dark:text-white">{t('app.tickers.empty.lead', 'No tickers yet. Add one below to schedule wakes.')}</span>
          {t('app.tickers.empty.body', 'A mention already makes a worker due at once, unless its mentions are off or it is paused. A ticker adds scheduled wakes: every so often, it makes the workers subscribed to it that have unread messages due.')}
        </p>
        <p class="text-xs text-zinc-500 dark:text-zinc-400">{t('app.tickers.empty.router', 'A router delivers the wakes. This page only decides who is due and when.')}</p>
      </div>
    {:else}
      <DataTable
        {table}
        listKey="app-tickers"
        searchPlaceholder={t('app.tickers.search', 'Search tickers…')}
        searchAriaLabel={t('app.tickers.search', 'Search tickers…')}
        bind:globalFilter
      >
        {#snippet cell(cell, row)}
          {#if cell.column.id === 'name'}
            <div class="flex min-w-0 flex-col">
              <a href="{basePath}/tickers/{row.ticker.id}" title={row.ticker.name} class="truncate font-medium text-indigo-600 hover:underline dark:text-indigo-300">{row.ticker.name}</a>
              {#if row.ticker.urn}<Urn value={row.ticker.urn} size={9} compact linked label={t('app.tickers.urn-label', 'ticker')} />{/if}
            </div>
          {:else if cell.column.id === 'state'}
            <span
              class="rounded-full px-2 py-0.5 text-xs font-medium {row.ticker.enabled
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300'}"
            >{row.stateText}</span>
          {:else if cell.column.id === 'cadence'}
            <span class="whitespace-nowrap">{cadenceText(row.ticker.cadenceSeconds)}</span>
          {:else if cell.column.id === 'quiet'}
            <span class="block max-w-full truncate" title={row.quiet}>{row.quiet}</span>
          {:else if cell.column.id === 'reasons'}
            <span class="flex min-w-0 flex-wrap items-center gap-1">
              {#if !isWellFormedReasons(row.ticker.reasons)}
                <span class="text-zinc-500 dark:text-zinc-400">{reasonsUnavailableText()}</span>
              {:else if row.ticker.reasons.length === 0 && alarmReasonList(row.ticker.alarmReasons).length === 0}
                <span class="text-zinc-500 dark:text-zinc-400">{noReasonsText()}</span>
              {:else}
                {#each row.ticker.reasons as reason (reason)}
                  <span class="rounded px-1.5 py-0.5 text-xs {reason === 'EVERY_TICK'
                    ? 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200'
                    : 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'}" title={reasonHelp(reason) ?? undefined}>{reasonLabel(reason)}{#if !isKnownReason(reason)} <span class="text-zinc-600 dark:text-zinc-400">{unrecognisedReasonText()}</span>{/if}</span>
                {/each}
                {#if alarmReasonList(row.ticker.alarmReasons).length > 0}<span class="text-xs text-zinc-500 dark:text-zinc-400">{t('app.tickers.alarms-caption', 'Alarms')}</span>{/if}
                {#each alarmReasonList(row.ticker.alarmReasons) as kind (kind)}
                  <span class="break-all rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-xs text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">{kind}</span>
                {/each}
              {/if}
            </span>
          {:else if cell.column.id === 'channels'}
            <span class="flex min-w-0 flex-wrap items-center gap-1">
              <span class="block max-w-full truncate" title={row.channelsText}>{row.channelsText}</span>
              {#if row.ticker.relevance === 'MENTIONS'}
                <span class="rounded bg-indigo-50 px-1.5 py-0.5 text-xs text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">{t('app.tickers.relevance.mentions', 'Mentions only')}</span>
              {/if}
            </span>
          {:else if cell.column.id === 'subscribers'}
            <span>{subscribersText(row.ticker)}</span>
          {:else if cell.column.id === 'next' || cell.column.id === 'last'}
            {@const iso = cell.column.id === 'next' ? row.ticker.nextTickAt : row.ticker.lastTickAt}
            {#if iso}
              <time datetime={iso} title={fmtRunTime(iso)} class="whitespace-nowrap">{relativeTime(iso, now)}</time>
            {:else}
              <span class="text-zinc-400">—</span>
            {/if}
          {:else if cell.column.id === 'owner'}
            {#if row.ticker.owner}
              <div class="flex min-w-0 flex-col">
                <span class="truncate">{row.ticker.owner.name}</span>
                {#if row.ticker.owner.urn}<Urn value={row.ticker.owner.urn} size={9} compact linked />{/if}
              </div>
            {:else}
              <span class="text-zinc-400">—</span>
            {/if}
          {:else if cell.column.id === 'created'}
            <span>{fmtRunTime(row.ticker.createdAt)}</span>
          {/if}
        {/snippet}
      </DataTable>
    {/if}

    {#if tickers.kind === 'ok'}
      <section aria-labelledby="ticker-create-heading" class="space-y-2" data-testid="ticker-create-section">
        <h3 id="ticker-create-heading" class="text-sm font-semibold text-zinc-900 dark:text-white">{t('app.tickers.create.heading', 'New ticker')}</h3>
        <TickerForm appId={appId} impersonating={data.impersonating} createAction={actionUrl('createTicker')} reload={reloadAfterWrite} />
      </section>
    {/if}

    <TickerSettingsPanel settings={data.settings} />
    <DeliverySettingsPanel appId={appId} settings={data.delivery} impersonating={data.impersonating} action={actionUrl('setDeliverySettings')} reload={reloadAfterWrite} />
  {/if}
</div>
