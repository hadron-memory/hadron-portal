<script lang="ts">
  import { cellText } from '$lib/empty-cell';
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  // #375 — "Check access": declares its two fields and renders the
  // effectiveAccess result (capability matrix + grants), mirroring the CLI's
  // `hadron access check` output. Form chrome + submit live in CommandForm.
  import { untrack } from 'svelte';
  import { superForm, type Infer, type SuperValidated } from 'sveltekit-superforms';
  import { zod4Client } from 'sveltekit-superforms/adapters';
  import { postFailureOnError, postFailureText, type MessageSink } from '$lib/forms/post-failure';
  import CommandForm from '$lib/components/commands/CommandForm.svelte';
  import type { CommandField, CommandFieldValue } from '$lib/components/commands/command-field';
  import Urn from '$lib/components/Urn.svelte';
  import DataTable from '$lib/components/table/DataTable.svelte';
  import { createSvelteTable } from '$lib/table/createSvelteTable.svelte';
  import { makeGlobalFilterFn } from '$lib/table/global-filter';
  import type { PortalColumnDef } from '$lib/table/features';
  import { t } from '$lib/i18n/t';
  import type { ActionData, PageData } from './$types';
  import { accessCheckSchema } from './schema';

  type AccessCheckForm = Infer<typeof accessCheckSchema, 'zod4'>;
  type AccessCheckSuperform = SuperValidated<AccessCheckForm, App.Superforms.Message, AccessCheckForm>;

  let { form, data }: { form: ActionData; data: PageData } = $props();
  const initialForm = untrack(() => (form?.form ?? data.form) as AccessCheckSuperform);
  const {
    form: commandForm,
    errors: commandErrors,
    message: commandMessage,
    submitting: commandSubmitting,
    enhance: commandEnhance,
  } = superForm<AccessCheckForm, App.Superforms.Message, AccessCheckForm>(initialForm, {
    // portal#2751: the POST may have gone through, so say it is unconfirmed.
    onError: postFailureOnError((): MessageSink => commandMessage, postFailureText({ kind: 'change', what: t('form.access-check.unconfirmed', 'the access check ran') })),
    validators: zod4Client(accessCheckSchema),
    validationMethod: 'oninput',
    scrollToError: 'smooth',
    autoFocusOnError: 'detect',
    clearOnSubmit: 'none',
  });

  // Seed once at mount. Prefer the action's echoed values (`form`) so a NO-JS
  // POST repopulates the form after submit; otherwise fall back to the deep-link
  // prefill. Seeding once is intentional: on an enhanced submit the component
  // persists and bind:value (enhance reset:false) keeps the typed values, so we
  // must NOT re-sync from `form`/`data` on re-render. untrack marks the
  // read-initial-value-only (the Svelte-documented fix for state_referenced_locally).
  let values = $state<Record<string, CommandFieldValue>>(
    untrack(() => ({
      _kind: $commandForm._kind,
      user: $commandForm.user ?? data.prefill.user,
      resource: $commandForm.resource ?? data.prefill.resource,
    })),
  );

  const fields: CommandField[] = [
    {
      name: 'user',
      label: t('commands.access-check.field.user', 'User'),
      kind: 'user',
      required: true,
      placeholder: t('commands.access-check.field.user.placeholder', '@handle or user id'),
      help: t('commands.access-check.field.user.help', 'The person whose access you want to check. Use @handle, hrn:user:<handle>, or a user id.'),
    },
    {
      name: 'resource',
      label: t('commands.access-check.field.resource', 'Resource'),
      kind: 'urn',
      required: true,
      placeholder: t('commands.access-check.field.resource.placeholder', 'hrn:memory:org::slug'),
      help: t('commands.access-check.field.resource.help', 'A fully-qualified resource URN (memory, node, agent, app, org, or user), or an AI-config id.'),
    },
  ];

  const textValue = (value: CommandFieldValue | undefined): string =>
    typeof value === 'string' ? value : '';

  function syncCommandForm(next: Record<string, CommandFieldValue>) {
    commandForm.update((current) => ({
      ...current,
      _kind: 'accessCheck',
      user: textValue(next.user),
      resource: textValue(next.resource),
    }));
  }

  const result = $derived(form && 'result' in form ? form.result : null);

  type GrantRow = NonNullable<typeof result>['grants'][number];
  const grantRows = $derived<GrantRow[]>(result?.grants ?? []);
  let grantFilter = $state('');
  const grantColumns: PortalColumnDef<GrantRow>[] = [
    { accessorKey: 'source', header: t('commands.access-check.grants.source', 'Source'), size: 260 },
    { accessorKey: 'role', header: t('commands.access-check.grants.role', 'Role'), size: 120 },
    { accessorFn: (g) => g.via ?? '—', id: 'via', header: t('commands.access-check.grants.via', 'Via'), size: 200 },
  ];
  const grantTable = createSvelteTable<GrantRow>({
    get data() {
      return grantRows;
    },
    columns: grantColumns,
    enableMultiSort: false,
    enableColumnResizing: true,
    columnResizeMode: 'onChange',
    state: {
      get globalFilter() {
        return grantFilter;
      },
    },
    onGlobalFilterChange: (u) => {
      grantFilter = typeof u === 'function' ? u(grantFilter) : u;
    },
    globalFilterFn: makeGlobalFilterFn<GrantRow>({}, {}),
    initialState: { pagination: { pageIndex: 0, pageSize: 20 } },
  });
  const error = $derived($commandMessage?.type === 'error' ? $commandMessage.text : null);

  const CAPS = [
    { key: 'canRead', label: t('commands.access-check.cap.read', 'READ') },
    { key: 'canWrite', label: t('commands.access-check.cap.write', 'WRITE') },
    { key: 'canManage', label: t('commands.access-check.cap.manage', 'MANAGE') },
    { key: 'canDelete', label: t('commands.access-check.cap.delete', 'DELETE') },
  ] as const;

  const subjectName = $derived(
    result ? (result.user.handle ? `@${result.user.handle}` : (result.user.name ?? result.user.email ?? result.user.id)) : '',
  );
</script>

<CommandForm
  {fields}
  bind:values
  action="?/run"
  submitLabel={t('commands.access-check.submit', 'Check access')}
  enhanceAction={commandEnhance}
  errors={$commandErrors}
  busy={$commandSubmitting}
  onValueChange={syncCommandForm}
/>

{#if error}
  <div role="alert" class="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300">
    {error}
  </div>
{/if}

<LiveRegion>
{#if result}
  <section class="space-y-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
    <!-- Subject + resource -->
    <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      <span class="font-medium text-zinc-900 dark:text-white">{subjectName}</span>
      <span class="text-zinc-400">{t('commands.access-check.result.on', 'on')}</span>
      <Urn value={result.resourceUrn} />
      <span class="rounded bg-zinc-100 px-1.5 py-0.5 text-xs text-zinc-500 dark:bg-zinc-800">{result.resourceKind}</span>
    </div>

    <!-- Role -->
    <div class="text-sm">
      <span class="text-zinc-500">{t('commands.access-check.result.role', 'Role:')}</span>
      <span class="ml-1 font-medium text-zinc-900 dark:text-white">{result.role ?? '—'}</span>
    </div>

    <!-- Capability matrix -->
    <div class="grid grid-cols-4 gap-2 text-center">
      {#each CAPS as cap (cap.key)}
        <div class="rounded-lg border border-zinc-200 py-2 dark:border-zinc-800">
          <div class="text-[0.65rem] font-medium tracking-wide text-zinc-500">{cap.label}</div>
          {#if result[cap.key]}
            <div class="text-lg font-semibold text-green-600 dark:text-green-400" aria-label={t('commands.access-check.cap.allowed', 'allowed')}>✓</div>
          {:else}
            <div class="text-lg font-semibold text-zinc-300 dark:text-zinc-600" aria-label={t('commands.access-check.cap.denied', 'denied')}>✗</div>
          {/if}
        </div>
      {/each}
    </div>

    <!-- Grants -->
    <div>
      <h2 class="mb-2 text-xs font-medium uppercase tracking-wide text-zinc-500">{t('commands.access-check.grants', 'Grants')}</h2>
      {#if result.grants.length === 0}
        <p class="text-sm text-zinc-500">{t('commands.access-check.grants.empty', 'No grants — this user has no access to this resource.')}</p>
      {:else}
        <DataTable
          table={grantTable}
          listKey="commands:access-check:grants"
          searchPlaceholder={t('commands.access-check.grants.search', 'Search grants')}
          searchAriaLabel={t('commands.access-check.grants.search', 'Search grants')}
          bind:globalFilter={grantFilter}
          bounded
          rowAttrs={() => ({ 'data-testid': 'access-check-grant-row' })}
        >
          {#snippet cell(cell)}
            {#if cell.column.id === 'source'}
              <!-- portal#2492: a grant source, role and via have no break opportunity, so they wrap anywhere inside the cell. -->
              <span class="block min-w-0 max-w-full [overflow-wrap:anywhere] font-mono text-xs">{cellText(cell.getValue())}</span>
            {:else}
              <span class="block min-w-0 max-w-full [overflow-wrap:anywhere]">{cellText(cell.getValue())}</span>
            {/if}
          {/snippet}
        </DataTable>
      {/if}
    </div>
  </section>
{/if}
</LiveRegion>
