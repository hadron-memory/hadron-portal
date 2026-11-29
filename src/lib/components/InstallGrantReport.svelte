<script lang="ts">
  import type { InstallGrantReport } from '$lib/grants/install-report';
  import DataTable from '$lib/components/table/DataTable.svelte';
  import { createSvelteTable } from '$lib/table/createSvelteTable.svelte';
  import { makeGlobalFilterFn } from '$lib/table/global-filter';
  import type { PortalColumnDef } from '$lib/table/features';
  import { t } from '$lib/i18n/t';
  let { report, appId }: { report: InstallGrantReport; appId: string } = $props();
  const componentId = $props.id();
  const headingId = `grant-report-${componentId}`;
  type Row = { status: string; requestNodeId: string; grantId?: string; reason?: string };
  const rows = $derived<Row[]>([
    ...report.written.map((r) => ({ ...r, status: t('install.report.written', 'Written — pending signature') })),
    ...report.alreadyPending.map((r) => ({ ...r, status: t('install.report.already', 'Already pending signature') })),
    ...report.skipped.map((r) => ({ ...r, status: t('install.report.skipped', 'Skipped') })),
  ]);
  function skipReason(reason: string): string {
    switch (reason) {
      case 'NO_ACTION': return t('install.report.reason.no-action', 'No action was specified');
      case 'ACTION_NOT_REGISTERED': return t('install.report.reason.unregistered', 'Action is not registered');
      case 'VALUES_INVALID': return t('install.report.reason.values', 'Values do not fit the action');
      case 'TERMS_INVALID': return t('install.report.reason.terms', 'Terms cannot be written');
      case 'NOT_ALLOWED': return t('install.report.reason.not-allowed', 'Request was not allowed');
      case 'REQUEST_UNREADABLE': return t('install.report.reason.unreadable', 'Request could not be read');
      default: return t('install.report.reason.unknown', 'Unknown reason');
    }
  }
  const columns: PortalColumnDef<Row>[] = [
    { id: 'result', header: t('install.report.column', 'Grant request'), accessorFn: (r) => `${r.status} ${r.requestNodeId} ${r.grantId ?? ''} ${r.reason ?? ''} ${r.reason ? skipReason(r.reason) : ''}`, enableHiding: false },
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
<section class="space-y-3 rounded-lg border border-zinc-300 p-4 dark:border-zinc-700" aria-labelledby={headingId}>
  <h2 id={headingId} class="font-semibold">{t('install.report.title', 'Grant requests')}</h2>
  <p class="text-sm">{t('install.report.pending-help', 'Requests allow nothing until a person signs the pending grants. Skipped requests remain in the agent’s memory.')}</p>
  <a class="text-indigo-700 underline dark:text-indigo-300" href={`/app/apps/${encodeURIComponent(appId)}/grants`}>{t('install.report.grants-link', 'View grants')}</a>
  {#if rows.length === 0}
    <p>{t('install.report.empty', 'No grant requests were reported.')}</p>
  {:else}
    <DataTable {table} bind:globalFilter listKey="install-grant-report" searchPlaceholder={t('install.report.search', 'Search grant requests')} searchAriaLabel={t('install.report.search-label', 'Search grant requests')} contentHeight fitOnPhone>
      {#snippet cell(_cell, row)}
        <div class="space-y-1 break-all"><p>{row.status}</p><p>{t('install.report.request', 'Request node')}: {row.requestNodeId}</p>{#if row.grantId}<p>{t('install.report.grant', 'Grant')}: {row.grantId}</p>{/if}{#if row.reason}<p>{t('install.report.reason', 'Reason')}: {skipReason(row.reason)} ({row.reason})</p>{/if}</div>
      {/snippet}
    </DataTable>
  {/if}
</section>
