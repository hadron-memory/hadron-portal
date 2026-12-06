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
  import { invalidateAll } from '$app/navigation';
  import { tick, untrack } from 'svelte';
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  import type { PortalColumnDef } from '$lib/table/features';
  import { createSvelteTable } from '$lib/table/createSvelteTable.svelte';
  import DataTable from '$lib/components/table/DataTable.svelte';
  import { t } from '$lib/i18n/t';
  import {
    GOOGLE_SERVICES,
    HUB_COLUMN_WIDTHS,
    eligibleAccounts,
    groupGoogleAccounts,
    type GoogleAccountRow,
    type GoogleConnectResult,
    type GoogleDisconnectOutcome as DisconnectOutcome,
    type GoogleProvider,
  } from '$lib/integrations/google-hub';
  import type { ExchangeConnection } from '$lib/types';

  let {
    connections,
    orgId,
    userId,
    result = null,
    ondisconnect,
    disconnectOutcome = null,
  }: {
    connections: ExchangeConnection[];
    orgId: string;
    userId: string;
    result?: GoogleConnectResult | null;
    /** The page owns the confirmed disconnect flow; the hub only names the row. It settles when that flow ends. */
    ondisconnect: (connectionId: string) => void | 'declined' | Promise<void | 'declined'>;
    disconnectOutcome?: DisconnectOutcome | null;
  } = $props();

  // One action at a time (portal#3028). `pending` is set synchronously in the handler, before any await, so a
  // second click, Enter or Space is refused by code: aria-disabled blocks nothing by itself. Only the switch
  // being changed shows it; the others stay as they are and the table does not dim on every click.
  type Pending = { verb: 'on' | 'off' | 'connect'; provider: GoogleProvider; account: string | null };
  let pending = $state<Pending | null>(null);
  const startEnhance = (input: { formData?: FormData; cancel?: () => void } = {}) => {
    if (pending) { input.cancel?.(); return; }
    const provider = String(input.formData?.get?.('provider') ?? '') as GoogleProvider;
    const account = (input.formData?.get?.('account') as string | null | undefined) || null;
    pending = { verb: account ? 'on' : 'connect', provider, account };
    dismissedOutcome = disconnectOutcome;
    return async ({ result, update }: { result?: { type?: string }; update: () => Promise<void> }) => {
      try {
        await update();
        // SvelteKit re-reads the page only after a success; a refusal leaves the rows (and the choice
        // offered from them) as they were, so the hub asks for them again.
        if (result?.type === 'failure') await invalidateAll();
      } finally {
        pending = null;
      }
    };
  };
  const isPending = (provider: GoogleProvider, account: string | null) =>
    pending !== null && pending.provider === provider && pending.account === account;

  let root = $state<HTMLElement>();
  type FocusPlan = { provider: GoogleProvider; account: string; next: string | null; prev: string | null; base: ExchangeConnection[] };
  let focusPlan: FocusPlan | null = null;
  const rowFor = (email: string | null) => (email ? [...(root?.querySelectorAll<HTMLElement>('[data-account]') ?? [])].find((r) => r.getAttribute('data-account') === email) : undefined);
  // The same account's same switch; when that row is gone, the next account's first switch, else the
  // previous one's, else the first connect button. Never the page top.
  async function restoreFocus(plan: FocusPlan) {
    const aim = () => {
      const own = rowFor(plan.account)?.querySelector<HTMLElement>(`[data-testid="google-toggle"][data-provider="${plan.provider}"]`);
      const first = (email: string | null) => rowFor(email)?.querySelector<HTMLElement>('[data-testid="google-toggle"]');
      return own ?? first(plan.next) ?? first(plan.prev) ?? root?.querySelector<HTMLElement>('[data-testid="google-connect-new"]');
    };
    await tick();
    aim()?.focus();
    // The table re-renders its rows a moment after the data changes, which drops a focused switch to <body> (portal#3038
    // QA, real browser). Re-assert while focus is still nowhere; stop as soon as it is anywhere.
    for (const wait of [16, 50, 150]) {
      await new Promise((resolve) => setTimeout(resolve, wait));
      if (!root?.isConnected) return;
      const active = document.activeElement;
      if (active && active !== document.body && active !== document.documentElement) return;
      aim()?.focus();
    }
  }
  $effect(() => {
    const current = connections;
    untrack(() => {
      if (focusPlan && current !== focusPlan.base) { const plan = focusPlan; focusPlan = null; void restoreFocus(plan); }
    });
  });
  // A refused disconnect changes no row, so nothing re-renders: the switch keeps its place and focus.
  let dismissedOutcome = $state<DisconnectOutcome | null>(null);
  let rowGoes: { account: string; provider: GoogleProvider; gone: boolean } | null = null;
  const accountGone = (o: DisconnectOutcome) => rowGoes && rowGoes.account === o.account && rowGoes.provider === o.provider ? rowGoes.gone : !accounts.some((a) => a.mailboxEmail === o.account);
  const outcome = $derived(disconnectOutcome && disconnectOutcome !== dismissedOutcome ? disconnectOutcome : null);

  function switchOff(row: GoogleAccountRow, provider: GoogleProvider, connectionId: string) {
    if (pending) return;
    const at = accounts.findIndex((a) => a.mailboxEmail === row.mailboxEmail);
    pending = { verb: 'off', provider, account: row.mailboxEmail };
    // Known now, not after the refresh: the last service on in a row takes the row with it.
    rowGoes = { account: row.mailboxEmail, provider, gone: Object.keys(row.services).length === 1 };
    dismissedOutcome = disconnectOutcome;
    focusPlan = { provider, account: row.mailboxEmail, next: accounts[at + 1]?.mailboxEmail ?? null, prev: accounts[at - 1]?.mailboxEmail ?? null, base: connections };
    void Promise.resolve(ondisconnect(connectionId)).then((how) => {
      // A declined confirm changes nothing: drop the plan so a later, unrelated refresh cannot move focus.
      if (how === 'declined') focusPlan = null;
    }).finally(() => {
      pending = null;
      // Nothing to re-read after a refusal: put focus back where it was.
      if (focusPlan && disconnectOutcome && !disconnectOutcome.ok) { const plan = focusPlan; focusPlan = null; void restoreFocus(plan); }
    });
  }

  const accounts = $derived(groupGoogleAccounts(connections, { orgId, userId }));
  const label = (p: GoogleProvider) => GOOGLE_SERVICES.find((s) => s.provider === p)!.label;

  const pendingText = (p: Pending) => p.verb === 'connect'
    ? t('org.integrations.google.pendingConnect', 'Connecting {service}…', { service: label(p.provider) })
    : p.verb === 'on'
      ? t('org.integrations.google.pendingOn', 'Turning on {service} for {account}…', { service: label(p.provider), account: p.account ?? '' })
      : t('org.integrations.google.pendingOff', 'Turning off {service} for {account}…', { service: label(p.provider), account: p.account ?? '' });

  // "Pick another account" closes the refusal and leaves the toggles to choose from.
  let dismissed = $state<GoogleConnectResult | null>(null);
  const shown = $derived(result && result !== dismissed ? result : null);
  // Display only: the action re-derives the hint from the caller's own rows and the server stays the judge.
  const noneEligible = $derived(!!shown?.provider && eligibleAccounts(accounts, shown.provider).length === 0);

  // One Services column, each switch labelled in its cell: a column per service
  // left 23px of header on a phone, and the names clipped.
  const columns: PortalColumnDef<GoogleAccountRow>[] = [
    { accessorKey: 'mailboxEmail', header: t('org.integrations.google.account', 'Account'), enableHiding: false, size: HUB_COLUMN_WIDTHS.account },
    { id: 'services', header: t('org.integrations.google.services', 'Services'), enableHiding: false, enableSorting: false, size: HUB_COLUMN_WIDTHS.services },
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

<section bind:this={root} aria-labelledby="google-hub-title" data-testid="google-connect-hub" class="mb-4 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
  <h3 id="google-hub-title" class="text-sm font-medium text-zinc-900 dark:text-white">{t('org.integrations.google.title', 'Google')}</h3>
  <p class="mt-1 mb-3 text-xs text-zinc-500 dark:text-zinc-400">{t('org.integrations.google.help', 'Turn a service on for an account you already connected and Google can skip the account picker.')}</p>

  <LiveRegion>
    {#if pending}
      <p class="mb-3 text-xs text-zinc-600 dark:text-zinc-400">{pendingText(pending)}</p>
    {:else if outcome?.ok}
      <div class="mb-3 rounded-lg border border-green-300 bg-green-50 px-4 py-3 text-sm text-green-800 dark:border-green-800 dark:bg-green-950 dark:text-green-300">{accountGone(outcome)
        ? t('org.integrations.google.disconnectedGone', '{service} for {account} disconnected. The account is no longer listed.', { service: label(outcome.provider), account: outcome.account })
        : t('org.integrations.google.disconnected', '{service} for {account} disconnected.', { service: label(outcome.provider), account: outcome.account })}</div>
    {/if}
  </LiveRegion>
  <div role="alert" data-testid="google-disconnect-alert">
    {#if outcome && !outcome.ok}
      <div class="mb-3 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-200">{outcome.unconfirmed
        ? t('org.integrations.google.disconnectUnconfirmed', 'No answer came back for {service} for {account}, so it may or may not be disconnected. Reload the page and check before trying again.', { service: label(outcome.provider), account: outcome.account })
        : t('org.integrations.google.disconnectFailed', '{service} for {account} could not be disconnected. Try again.', { service: label(outcome.provider), account: outcome.account })}</div>
    {/if}
  </div>

  <div role="alert" data-testid="google-connect-refusal-region">
  {#if shown}
    <div data-testid="google-connect-refusal" data-state={shown.state} class="mb-3 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-200">
      {#if shown.state === 'invalid-hint'}
        <p>{noneEligible
          ? t('org.integrations.google.invalidHintNone', 'Google could not continue with that account for {service}. None of the accounts listed can be used for it, so continue without choosing one.', { service: label(shown.provider!) })
          : t('org.integrations.google.invalidHint', 'Google could not continue with that account for {service}.', { service: shown.provider ? label(shown.provider) : 'Google' })}</p>
        <div class="mt-2 flex flex-wrap gap-2">
          {#if shown.provider}
            <form method="POST" action="?/connectGoogle" use:enhance={startEnhance}>
              <input type="hidden" name="provider" value={shown.provider} />
              <button type="submit" aria-disabled={isPending(shown.provider, null) ? 'true' : undefined} aria-busy={isPending(shown.provider, null) ? 'true' : undefined} data-testid="google-connect-plain" class="rounded-md border border-red-300 px-3 py-1.5 text-xs font-medium hover:bg-red-100 dark:border-red-800 dark:hover:bg-red-900">{t('org.integrations.google.connectWithout', 'Connect without choosing an account')}</button>
            </form>
          {/if}
          {#if !noneEligible}<button type="button" data-testid="google-pick-another" onclick={() => (dismissed = result)} class="rounded-md border border-red-300 px-3 py-1.5 text-xs font-medium hover:bg-red-100 dark:border-red-800 dark:hover:bg-red-900">{t('org.integrations.google.pickAnother', 'Choose an account below')}</button>{/if}
        </div>
      {:else if shown.state === 'unknown-account'}
        {accounts.length > 0
          ? t('org.integrations.google.unknownAccount', 'That account is not one you have connected here. Pick one from the list.')
          : t('org.integrations.google.unknownAccountNone', 'That account is not one you have connected here.')}
      {:else if shown.state === 'unreachable'}
        {t('org.integrations.google.unreachable', 'Could not reach the server to start Google sign-in.')}
      {:else}
        {t('org.integrations.google.startFailed', 'Failed to start Google sign-in.')}
      {/if}
    </div>
  {/if}
  </div>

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
              aria-disabled={isPending(provider, row.mailboxEmail) ? 'true' : undefined}
              aria-busy={isPending(provider, row.mailboxEmail) ? 'true' : undefined}
              onclick={() => switchOff(row, provider, conn.id)}
              class="relative inline-flex h-6 w-11 items-center rounded-full border border-indigo-700 bg-indigo-600 transition-colors aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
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
                aria-disabled={isPending(provider, row.mailboxEmail) ? 'true' : undefined}
                aria-busy={isPending(provider, row.mailboxEmail) ? 'true' : undefined}
                class="relative inline-flex h-6 w-11 items-center rounded-full border border-zinc-500 bg-zinc-300 transition-colors aria-disabled:cursor-not-allowed aria-disabled:opacity-60 dark:border-zinc-400 dark:bg-zinc-700"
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
        <button type="submit" aria-disabled={isPending(s.provider, null) ? 'true' : undefined} aria-busy={isPending(s.provider, null) ? 'true' : undefined} aria-label={accounts.length === 0 ? t('org.integrations.google.connectFirstVia', 'Connect {service} with Google', { service: s.label }) : t('org.integrations.google.connectVia', 'Connect {service} with another Google account', { service: s.label })} data-testid="google-connect-new" data-provider={s.provider} class="rounded-md border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800">{s.label}</button>
      </form>
    {/each}
  </div>
</section>
