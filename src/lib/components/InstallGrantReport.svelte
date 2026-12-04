<script lang="ts">
  import { skipReasonLabel, type InstallGrantReport } from '$lib/grants/install-report';
  import DataTable from '$lib/components/table/DataTable.svelte';
  import { createSvelteTable } from '$lib/table/createSvelteTable.svelte';
  import { makeGlobalFilterFn } from '$lib/table/global-filter';
  import type { PortalColumnDef } from '$lib/table/features';
  import { t } from '$lib/i18n/t';
  let { report, appId }: { report: InstallGrantReport; appId: string } = $props();
  type Row = { status: string; requestNodeId: string; grantId?: string; reason?: string };
  const rows = $derived<Row[]>([
    ...report.written.map((r) => ({ ...r, status: t('install.report.written', 'Written — pending signature') })),
    ...report.alreadyPending.map((r) => ({ ...r, status: t('install.report.already', 'Already pending signature') })),
    ...report.skipped.map((r) => ({ ...r, status: t('install.report.skipped', 'Skipped') })),
  ]);
  const columns: PortalColumnDef<Row>[] = [
    { id: 'result', header: t('install.report.column', 'Grant request'), accessorFn: (r) => `${r.status} ${r.requestNodeId} ${r.grantId ?? ''} ${r.reason ?? ''} ${r.reason ? skipReasonLabel(r.reason) : ''}`, enableHiding: false },
  ];
  let globalFilter = $state('');
  const table = createSvelteTable<Row>({
    get data() { return rows; }, columns,
    state: { get globalFilter() { return globalFilter; } },
    onGlobalFilterChange: (update) => { globalFilter = typeof update === 'function' ? update(globalFilter) : update; },
    globalFilterFn: makeGlobalFilterFn<Row>({}),
    initialState: { pagination: { pageIndex: 0, pageSize: 10 } },
  });
</script>
<section class="space-y-3 rounded-lg border border-zinc-300 p-4 dark:border-zinc-700" aria-label={t('install.report.title', 'Grant requests')}>
  <h2 class="font-semibold">{t('install.report.title', 'Grant requests')}</h2>
  <p class="text-sm">{t('install.report.pending-help', 'Requests allow nothing until a person signs the pending grants. Skipped requests remain in the agent’s memory.')}</p>
  <a class="text-indigo-700 underline dark:text-indigo-300" href={`/app/apps/${encodeURIComponent(appId)}/grants`}>{t('install.report.grants-link', 'View grants')}</a>
  <!-- An empty report is stated once, by the install summary; this section only lists rows. -->
  {#if rows.length > 0}
    <DataTable {table} bind:globalFilter listKey="install-grant-report" searchPlaceholder={t('install.report.search', 'Search grant requests')} searchAriaLabel={t('install.report.search-label', 'Search grant requests')} contentHeight>
      {#snippet cell(_cell, row)}
        <div class="space-y-1 break-all"><p>{row.status}</p><p>{t('install.report.request', 'Request node')}: {row.requestNodeId}</p>{#if row.grantId}<p>{t('install.report.grant', 'Grant')}: {row.grantId}</p>{/if}{#if row.reason}{@const parts = row.reason.split('_')}<p>{t('install.report.reason', 'Reason')}: {skipReasonLabel(row.reason)} <!-- #2987: the code breaks after an underscore, never inside a word; overflow-wrap only steps in for a single segment wider than the row. --><span class="font-mono text-xs break-normal [overflow-wrap:anywhere]">({#each parts as part, i}{part}{#if i < parts.length - 1}_<wbr />{/if}{/each})</span></p>{/if}</div>
      {/snippet}
    </DataTable>
  {/if}
</section>
