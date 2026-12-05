<!--
  portal#2396 — the Google connect hub: Gmail / Calendar / Drive as per-account
  toggles. Turning a service on for an account you already hold chains the
  connect: the chosen row's address rides as the core's `accountHint`, so Google
  skips its account picker (hadron-server#2948, rulings 0155 / 0156).

  The address is a selector the server re-checks against the caller's own rows;
  nothing here accepts a typed address. After the callback the table is read
  from the connection rows, so it shows what Google authenticated, never what
  was hinted.
-->
<script lang="ts">
  import { enhance } from '$app/forms';
  import type { PortalColumnDef } from '$lib/table/features';
  import { createSvelteTable } from '$lib/table/createSvelteTable.svelte';
  import DataTable from '$lib/components/table/DataTable.svelte';
  import { t } from '$lib/i18n/t';
  import {
    GOOGLE_SERVICES,
    HUB_COLUMN_WIDTHS,
    groupGoogleAccounts,
    type GoogleAccountRow,
    type GoogleConnectResult,
    type GoogleProvider,
  } from '$lib/integrations/google-hub';
  import type { ExchangeConnection } from '$lib/types';

  let {
    connections,
    orgId,
    userId,
    result = null,
    ondisconnect,
    disconnecting = false,
  }: {
    connections: ExchangeConnection[];
    orgId: string;
    userId: string;
    result?: GoogleConnectResult | null;
    /** The page owns the confirmed disconnect flow; the hub only names the row. */
    ondisconnect: (connectionId: string) => void;
    /** A disconnect from this hub is in flight (the page owns that form). */
    disconnecting?: boolean;
  } = $props();

  // One connect at a time: a double click must not post twice.
  let starting = $state(false);
  const busy = $derived(starting || disconnecting);
  const startEnhance = () => {
    starting = true;
    return async ({ update }: { update: () => Promise<void> }) => {
      try {
        await update();
      } finally {
        starting = false;
      }
    };
  };

  const accounts = $derived(groupGoogleAccounts(connections, { orgId, userId }));
  const label = (p: GoogleProvider) => GOOGLE_SERVICES.find((s) => s.provider === p)!.label;

  // "Pick another account" closes the refusal and leaves the toggles to choose from.
  let dismissed = $state<GoogleConnectResult | null>(null);
  const shown = $derived(result && result !== dismissed ? result : null);

  // One Services column, each switch labelled in its cell: a column per service
  // left 23px of header on a phone, and the names clipped.
  const columns: PortalColumnDef<GoogleAccountRow>[] = [
    { accessorKey: 'mailboxEmail', header: t('org.integrations.google.account', 'Account'), enableHiding: false, size: HUB_COLUMN_WIDTHS.account },
    { id: 'services', header: t('org.integrations.google.services', 'Services'), enableSorting: false, size: HUB_COLUMN_WIDTHS.services },
  ];

  const table = createSvelteTable<GoogleAccountRow>({
    get data() { return accounts; },
    columns,
    enableMultiSort: false,
    enableColumnResizing: true,
    columnResizeMode: 'onChange',
    initialState: { pagination: { pageIndex: 0, pageSize: Number.MAX_SAFE_INTEGER } },
  });
</script>

<section aria-labelledby="google-hub-title" aria-busy={busy} data-testid="google-connect-hub" class="mb-4 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
  <h3 id="google-hub-title" class="text-sm font-medium text-zinc-900 dark:text-white">{t('org.integrations.google.title', 'Google')}</h3>
  <p class="mt-1 mb-3 text-xs text-zinc-500 dark:text-zinc-400">{t('org.integrations.google.help', 'Turn a service on for an account you already connected and Google can skip the account picker.')}</p>

  {#if shown}
    <div role="alert" data-testid="google-connect-refusal" data-state={shown.state} class="mb-3 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-200">
      {#if shown.state === 'invalid-hint'}
        <p>{t('org.integrations.google.invalidHint', 'Google could not continue with that account for {service}.', { service: shown.provider ? label(shown.provider) : 'Google' })}</p>
        <div class="mt-2 flex flex-wrap gap-2">
          {#if shown.provider}
            <form method="POST" action="?/connectGoogle" use:enhance={startEnhance}>
              <input type="hidden" name="provider" value={shown.provider} />
              <button type="submit" disabled={busy} data-testid="google-connect-plain" class="rounded-md border border-red-300 px-3 py-1.5 text-xs font-medium hover:bg-red-100 dark:border-red-800 dark:hover:bg-red-900">{t('org.integrations.google.connectWithout', 'Connect without choosing an account')}</button>
            </form>
          {/if}
          <button type="button" data-testid="google-pick-another" onclick={() => (dismissed = result)} class="rounded-md border border-red-300 px-3 py-1.5 text-xs font-medium hover:bg-red-100 dark:border-red-800 dark:hover:bg-red-900">{t('org.integrations.google.pickAnother', 'Choose an account below')}</button>
        </div>
      {:else if shown.state === 'unknown-account'}
        {t('org.integrations.google.unknownAccount', 'That account is not one you have connected here. Pick one from the list.')}
      {:else if shown.state === 'unreachable'}
        {t('org.integrations.google.unreachable', 'Could not reach the server to start Google sign-in.')}
      {:else}
        {t('org.integrations.google.startFailed', 'Failed to start Google sign-in.')}
      {/if}
    </div>
  {/if}

  {#if accounts.length === 0}
    <p data-testid="google-hub-empty" class="mb-3 text-sm text-zinc-500 dark:text-zinc-400">{t('org.integrations.google.empty', 'No Google account is connected yet.')}</p>
  {:else}
    <DataTable
      {table}
      listKey="org:integrations:google"
      searchPlaceholder={t('org.integrations.google.search', 'Search accounts')}
      searchAriaLabel={t('org.integrations.google.search', 'Search accounts')}
      labelledBy="google-hub-title"
      showSearch={false}
      showFooter={false}
      contentHeight
      rowAttrs={(row) => ({ 'data-testid': 'google-account-row', 'data-account': row.mailboxEmail })}
    >
      {#snippet cell(cell, row)}
        {#if cell.column.id === 'mailboxEmail'}
          <div class="break-all font-mono text-[11px] leading-tight" title={row.mailboxEmail}>{row.mailboxEmail}</div>
        {:else}
          <div class="flex flex-col gap-1.5">
            {#each GOOGLE_SERVICES as service (service.provider)}
              {@const provider = service.provider}
              {@const conn = row.services[provider]}
              <div class="flex items-center justify-between gap-2">
                <span data-testid="google-service-label" class="text-xs text-zinc-700 dark:text-zinc-300">{service.label}</span>
          {#if conn}
            <button
              type="button"
              role="switch"
              aria-checked="true"
              aria-label={t('org.integrations.google.switchName', '{service} for {account}', { service: label(provider), account: row.mailboxEmail })}
              data-testid="google-toggle"
              data-provider={provider}
              data-connected="true"
              disabled={busy}
              onclick={() => ondisconnect(conn.id)}
              class="relative inline-flex h-6 w-11 items-center rounded-full border border-indigo-700 bg-indigo-600 transition-colors disabled:cursor-not-allowed disabled:opacity-50"
            ><span class="inline-block h-4 w-4 translate-x-[22px] rounded-full bg-white transition-transform"></span></button>
          {:else}
            <form method="POST" action="?/connectGoogle" use:enhance={startEnhance}>
              <input type="hidden" name="provider" value={provider} />
              <input type="hidden" name="account" value={row.mailboxEmail} />
              <button
                type="submit"
                role="switch"
                aria-checked="false"
                aria-label={t('org.integrations.google.switchName', '{service} for {account}', { service: label(provider), account: row.mailboxEmail })}
                data-testid="google-toggle"
                data-provider={provider}
                data-connected="false"
                disabled={busy}
                class="relative inline-flex h-6 w-11 items-center rounded-full border border-zinc-500 bg-zinc-300 transition-colors disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-400 dark:bg-zinc-700"
              ><span class="inline-block h-4 w-4 translate-x-1 rounded-full bg-white transition-transform"></span></button>
            </form>
          {/if}
              </div>
            {/each}
          </div>
        {/if}
      {/snippet}
    </DataTable>
  {/if}

  <div class="mt-3 flex flex-wrap items-center gap-2" data-testid="google-add-account">
    <span class="text-xs text-zinc-500 dark:text-zinc-400">{accounts.length === 0 ? t('org.integrations.google.connectFirst', 'Connect with Google:') : t('org.integrations.google.connectAnother', 'Connect another account:')}</span>
    {#each GOOGLE_SERVICES as s (s.provider)}
      <form method="POST" action="?/connectGoogle" use:enhance={startEnhance}>
        <input type="hidden" name="provider" value={s.provider} />
        <button type="submit" disabled={busy} aria-label={accounts.length === 0 ? t('org.integrations.google.connectFirstVia', 'Connect {service} with Google', { service: s.label }) : t('org.integrations.google.connectVia', 'Connect {service} with another Google account', { service: s.label })} data-testid="google-connect-new" data-provider={s.provider} class="rounded-md border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800">{s.label}</button>
      </form>
    {/each}
  </div>
</section>
