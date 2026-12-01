<!-- hadron-portal#2837: validation findings (problems, or declarations) as a TanStack grid. -->
<script lang="ts">
  import type { PortalColumnDef } from '$lib/table/features';
  import { createSvelteTable } from '$lib/table/createSvelteTable.svelte';
  import DataTable from '$lib/components/table/DataTable.svelte';
  import Urn from '$lib/components/Urn.svelte';
  import { makeGlobalFilterFn } from '$lib/table/global-filter';
  import { validationCheckLabel, type ValidationFinding } from '$lib/memory-validation';
  import { t } from '$lib/i18n/t';

  let { rows, memoryId, listKey, searchLabel }: {
    rows: ValidationFinding[];
    memoryId: string;
    listKey: string;
    searchLabel: string;
  } = $props();

  let globalFilter = $state('');

  // The three widths fit the Info tab's column, so Detail is not scrolled out of view.
  const columns: PortalColumnDef<ValidationFinding>[] = [
    { id: 'kind', accessorFn: (r) => validationCheckLabel(r.kind), header: t('memory-info.validation.col.check', 'Check'), size: 140 },
    { accessorKey: 'nodeLoc', header: t('memory-info.validation.col.node', 'Node'), enableHiding: false, size: 230 },
    { accessorKey: 'detail', header: t('memory-info.validation.col.detail', 'Detail'), size: 280 },
  ];

  const table = createSvelteTable<ValidationFinding>({
    get data() {
      return rows;
    },
    columns,
    enableMultiSort: false,
    enableColumnResizing: true,
    columnResizeMode: 'onChange',
    state: {
      get globalFilter() {
        return globalFilter;
      },
    },
    onGlobalFilterChange: (u) => {
      globalFilter = typeof u === 'function' ? u(globalFilter) : u;
    },
    // The URN chip is not the node column's accessor, so a pasted URN still finds the row.
    globalFilterFn: makeGlobalFilterFn<ValidationFinding>({}, { nodeLoc: (r) => r.nodeUrn ?? '' }),
    initialState: { pagination: { pageIndex: 0, pageSize: 10 } },
  });
</script>

<DataTable {table} {listKey} bind:globalFilter bounded searchPlaceholder={searchLabel} searchAriaLabel={searchLabel}>
  {#snippet cell(c, row)}
    {#if c.column.id === 'kind'}
      <span class="text-xs text-zinc-700 dark:text-zinc-300">{validationCheckLabel(row.kind)}</span>
    {:else if c.column.id === 'nodeLoc'}
      <div class="min-w-0">
        <a href={`/app/memories/${memoryId}/nodes/${row.nodeId}`} class="block truncate font-medium text-indigo-600 hover:underline dark:text-indigo-300">{row.nodeLoc}</a>
        {#if row.nodeUrn}<div class="mt-0.5"><Urn value={row.nodeUrn} type="node" size={8} /></div>{/if}
      </div>
    {:else if c.column.id === 'detail'}
      <div class="break-words text-xs text-zinc-700 dark:text-zinc-300">{row.detail}</div>
    {/if}
  {/snippet}
</DataTable>
