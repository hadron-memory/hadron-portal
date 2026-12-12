<script lang="ts">
  import { tick, untrack } from 'svelte';
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  import DataTable from '$lib/components/table/DataTable.svelte';
  import QuestionCard from '$lib/components/questions/QuestionCard.svelte';
  import Urn from '$lib/components/Urn.svelte';
  import { createSvelteTable } from '$lib/table/createSvelteTable.svelte';
  import type { PortalColumnDef } from '$lib/table/features';
  import { fmtRunTime } from '$lib/flow/runs';
  import { questionStateLabels } from '$lib/questions/labels';
  import { questionResultOf } from '$lib/questions/action-kinds';
  import type { QuestionActor, QuestionCardData } from '$lib/questions/types';
  import type { WaitingRow } from '$lib/server/waiting-questions';
  import { t } from '$lib/i18n/t';
  import type { ActionData, PageData } from './$types';

  /**
   * portal#3091 — "Waiting on me": the OPEN questions the caller decides, across Apps, answered in place. The server's
   * `awaitingMe` read is the gate: the table sorts and filters nothing, it shows the server's order (urgent first).
   * "Answer" opens the question's own card in a panel under the table. An answered row stays, marked, with its undo, until
   * the page is left or refreshed, because the next read no longer lists it (hrn:node:hadronmemory.com:specs:cor:dmo:140:09).
   */
  let { data, form }: { data: PageData; form?: ActionData } = $props();

  const fresh = $derived<WaitingRow[]>(data.waiting.kind === 'ok' ? data.waiting.items : []);
  const total = $derived(data.waiting.kind === 'ok' ? data.waiting.total : 0);
  // What the server's page is capped at; a list that fills it may have more.
  const capped = $derived(data.waiting.kind === 'ok' && (data.waiting.total > data.waiting.items.length || data.waiting.items.length >= 200));

  let shown = $state<WaitingRow[]>(untrack(() => fresh));
  let kept = $state<Record<string, true>>({});
  let selectedId = $state<string | null>(null);
  let formOwner = $state<string | null>(null);

  // A write answered: put the updated question in its row; an answer is kept on screen, an undo hands the row back to the read.
  $effect(() => {
    const f = form as { kind?: string; ok?: boolean; question?: QuestionCardData } | null | undefined;
    if (!f || !f.question) return;
    untrack(() => {
      formOwner = selectedId;
      if (!f.ok) return;
      const q = f.question!;
      const i = shown.findIndex((r) => r.id === q.id);
      if (i < 0) return;
      shown[i] = { ...shown[i], ...q, viewerId: shown[i].viewerId, impersonating: shown[i].impersonating };
      if (f.kind === 'answerQuestion') kept[q.id] = true;
      else delete kept[q.id];
    });
  });
  // The read came back: its rows, with the rows answered here put back where they were.
  $effect(() => {
    const next = fresh.slice();
    untrack(() => {
      const ids = new Set(next.map((r) => r.id));
      shown.forEach((r, i) => {
        if (kept[r.id] && !ids.has(r.id)) next.splice(Math.min(i, next.length), 0, r);
      });
      shown = next;
    });
  });
  // A refusal belongs to the question it was raised on, not to the next one opened.
  $effect(() => {
    if (form && !(form as { question?: unknown }).question) untrack(() => (formOwner = selectedId));
  });

  const selected = $derived(shown.find((r) => r.id === selectedId) ?? null);
  const result = $derived(formOwner === selectedId ? questionResultOf(form) : null);

  async function openCard(id: string) {
    selectedId = id;
    await tick();
    document.getElementById('question-card-title')?.focus();
  }

  const STATE_LABEL = $derived(questionStateLabels());
  const PRIORITY_LABEL = $derived<Record<string, string>>({
    URGENT: t('waiting.priority.urgent', 'Urgent'),
    HIGH: t('waiting.priority.high', 'High'),
    NORMAL: t('waiting.priority.normal', 'Normal'),
    LOW: t('waiting.priority.low', 'Low'),
  });
  // A person by name and handle only, never an id; a worker or App by name (with its URN where the read offers one).
  const personName = (p: { name: string | null; handle: string | null }) => p.name ?? p.handle ?? t('waiting.person.unnamed', 'Unnamed person');
  function asker(a: QuestionActor | null): { name: string; urn: string | null } | null {
    if (!a) return null;
    if (a.worker) return { name: a.worker.name ?? a.worker.handle ?? t('waiting.worker.unnamed', 'Unnamed worker'), urn: null };
    if (a.app) return { name: a.app.name ?? a.app.handle ?? t('waiting.app.unnamed', 'Unnamed App'), urn: null };
    if (a.user) return { name: personName(a.user), urn: null };
    return null;
  }
  const others = (r: WaitingRow) => r.deciders.filter((d) => d.id !== r.viewerId);
  const recommended = (r: WaitingRow) => {
    const o = r.options.find((x) => x.key === r.recommendation?.key);
    return o ? `${o.key}: ${o.label}` : (r.recommendation?.key ?? '');
  };
  const answerHere = (r: WaitingRow) => r.tier !== 'SIGNED' || r.answered;

  // The server sorts: no column sorts or searches this one page.
  const col = (c: PortalColumnDef<WaitingRow>): PortalColumnDef<WaitingRow> => ({ ...c, enableSorting: false, enableGlobalFilter: false });
  const columns: PortalColumnDef<WaitingRow>[] = [
    col({ id: 'title', accessorFn: (r) => r.title, header: t('waiting.col.question', 'Question'), enableHiding: false, size: 340 }),
    col({ id: 'priority', accessorFn: (r) => r.priority ?? '', header: t('waiting.col.priority', 'Priority'), size: 110 }),
    col({ id: 'app', accessorFn: (r) => r.app?.name ?? '', header: t('waiting.col.app', 'App'), size: 170 }),
    col({ id: 'askedBy', accessorFn: (r) => asker(r.askedBy)?.name ?? '', header: t('waiting.col.asked-by', 'Asked by'), size: 170 }),
    col({ id: 'asked', accessorFn: (r) => r.askedAt ?? '', header: t('waiting.col.asked', 'Asked'), size: 170 }),
    col({ id: 'neededBy', accessorFn: (r) => r.neededBy ?? '', header: t('waiting.col.needed-by', 'Needed by'), size: 170 }),
    col({ id: 'recommended', accessorFn: (r) => recommended(r), header: t('waiting.col.recommended', 'Recommended'), size: 200 }),
    col({ id: 'answer', accessorFn: () => '', header: t('waiting.col.answer', 'Answer'), enableHiding: false, size: 150 }),
  ];
  const table = createSvelteTable<WaitingRow>({
    get data() { return shown; },
    columns,
    getRowId: (r) => r.id,
    enableSorting: false,
    manualPagination: true,
    manualFiltering: true,
    enableGlobalFilter: false,
    enableMultiSort: false,
    enableColumnResizing: true,
    columnResizeMode: 'onChange',
    initialState: { pagination: { pageIndex: 0, pageSize: 200 } },
  });
</script>

<svelte:head><title>{t('waiting.head', 'Waiting on me')} · Hadron</title></svelte:head>

<div class="space-y-4">
  <h1 class="text-xl font-bold text-zinc-900 dark:text-white">{t('waiting.title', 'Waiting on me')}</h1>

  <!-- One live region, always mounted: its text comes and goes inside it, so a change is announced once (portal#2344). -->
  <LiveRegion class="space-y-1 text-sm text-zinc-600 dark:text-zinc-300">
    {#if data.waiting.kind === 'ok'}
      {#if shown.length === 0}
        <p data-testid="waiting-empty">{t('waiting.empty', 'Nothing is waiting on you.')}</p>
        {#if data.impersonating}
          <p class="text-amber-700 dark:text-amber-300">{t('waiting.impersonating', 'Questions are not shown while viewing as {user}.', { user: data.impersonating })}</p>
        {/if}
      {:else}
        <p>{total === 1 ? t('waiting.count.one', '1 question') : t('waiting.count.many', '{n} questions', { n: total })}</p>
        {#if capped}<p data-testid="waiting-capped">{t('waiting.capped', 'Showing the first 200 questions. There may be more.')}</p>{/if}
      {/if}
    {:else if data.waiting.kind === 'too-large'}
      <p data-testid="waiting-too-large" class="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">{t('waiting.too-large', 'Too many questions to list. Nothing is shown, which does not mean nothing is waiting on you.')}</p>
    {/if}
  </LiveRegion>

  {#if data.waiting.kind === 'failed'}
    <div role="alert" class="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
      {t('waiting.load-failed', 'Couldn’t load your questions. This is a loading failure, not an empty list. Reload to try again.')}
    </div>
  {/if}

  {#if shown.length > 0}
    <DataTable {table} listKey="questions:waiting" showSearch={false} showFooter={false} searchPlaceholder="" searchAriaLabel="">
      {#snippet cell(c, row)}
        {@const who = asker(row.askedBy)}
        {#if c.column.id === 'title'}
          <div class="flex min-w-0 flex-col gap-0.5">
            {#if row.portalUrl}<a href={row.portalUrl} class="[overflow-wrap:anywhere] font-medium text-indigo-600 hover:underline dark:text-indigo-300">{row.title}</a>{:else}<span class="[overflow-wrap:anywhere] font-medium">{row.title}</span>{/if}
            {#if kept[row.id]}<span class="text-xs font-medium text-emerald-700 dark:text-emerald-300">{t('waiting.answered', 'Answered')} · {STATE_LABEL[row.state] ?? row.state}</span>{/if}
            {#if others(row).length > 0}<span class="text-xs text-zinc-600 dark:text-zinc-400">{t('waiting.shared-with', 'Shared with {names}', { names: others(row).map(personName).join(', ') })}</span>{/if}
          </div>
        {:else if c.column.id === 'priority'}
          <span class="rounded-full bg-zinc-100 px-2 py-0.5 text-xs dark:bg-zinc-800">{PRIORITY_LABEL[row.priority ?? 'NORMAL'] ?? row.priority}</span>
        {:else if c.column.id === 'app'}
          {#if row.app}
            <span class="inline-flex min-w-0 flex-col"><span class="[overflow-wrap:anywhere]">{row.app.name ?? t('waiting.app.unnamed', 'Unnamed App')}</span>{#if row.app.urn}<Urn value={row.app.urn} />{/if}</span>
          {:else if row.appId}
            <span class="text-zinc-600 dark:text-zinc-400">{t('waiting.app.other', 'Another App')}</span>
          {:else}
            <span class="text-zinc-600 dark:text-zinc-400">{t('waiting.app.none', 'No App')}</span>
          {/if}
        {:else if c.column.id === 'askedBy'}
          {#if who}<span class="[overflow-wrap:anywhere]">{who.name}</span>{:else}<span class="text-zinc-500">—</span>{/if}
        {:else if c.column.id === 'asked'}
          <span class="text-zinc-600 dark:text-zinc-400">{fmtRunTime(row.askedAt)}</span>
        {:else if c.column.id === 'neededBy'}
          <span class="text-zinc-600 dark:text-zinc-400">{row.neededBy ? fmtRunTime(row.neededBy) : '—'}</span>
        {:else if c.column.id === 'recommended'}
          {#if row.recommendation}<span class="[overflow-wrap:anywhere]">{recommended(row)}</span>{:else}<span class="text-zinc-500">—</span>{/if}
        {:else if c.column.id === 'answer'}
          {#if answerHere(row)}
            <button
              type="button"
              data-testid="waiting-answer"
              aria-label={(row.answered ? t('waiting.open.label', 'Open: {title}', { title: row.title }) : t('waiting.answer.label', 'Answer: {title}', { title: row.title }))}
              aria-expanded={selectedId === row.id}
              onclick={() => openCard(row.id)}
              class="pointer-coarse:min-h-11 rounded border border-zinc-300 px-2 py-1 text-xs text-zinc-700 hover:bg-zinc-50 focus-visible:ring-2 focus-visible:ring-sky-500 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >{row.answered ? t('waiting.open', 'Open') : t('waiting.answer', 'Answer')}</button>
          {:else if row.portalUrl}
            <a href={row.portalUrl} class="text-xs text-indigo-600 hover:underline dark:text-indigo-300">{t('waiting.signed', 'Answer on its page')}</a>
          {:else}
            <span class="text-xs text-zinc-600 dark:text-zinc-400">{t('waiting.signed', 'Answer on its page')}</span>
          {/if}
        {/if}
      {/snippet}
    </DataTable>
  {/if}

  {#if selected}
    <div data-testid="waiting-panel">
      <QuestionCard
        question={selected}
        canAct={selected.viewerMayAnswer && !selected.impersonating && selected.tier !== 'SIGNED'}
        {result}
        actionRef={selected.urn}
        withdraw={false}
      />
    </div>
  {/if}
</div>
