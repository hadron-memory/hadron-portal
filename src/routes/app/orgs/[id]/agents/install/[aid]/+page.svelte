<script lang="ts">
  import InstallGrantReport from '$lib/components/InstallGrantReport.svelte';
  import { installReportSummary } from '$lib/grants/install-report';
  import { applyAction } from '$app/forms';
  import { invalidateAll } from '$app/navigation';
  import { refreshWithDeadline } from '$lib/forms/install-refresh-deadline';
  import { isExpectedInstallForm } from '$lib/forms/install-result';
  import LimitActionLink from '$lib/components/LimitActionLink.svelte';
  import LiveOutcome from '$lib/components/LiveOutcome.svelte';
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  import { onDestroy, tick, untrack } from 'svelte';
  import { superForm, type Infer, type SuperValidated } from 'sveltekit-superforms';
  import { zod4Client } from 'sveltekit-superforms/adapters';
  import SelectApp from '$lib/components/SelectApp.svelte';
  import { submittedForm } from '$lib/forms/submitted-form';
  import { installExistingAppSchema } from './schema';
  import Breadcrumb from '$lib/components/Breadcrumb.svelte';
  import Urn from '$lib/components/Urn.svelte';
  import { t } from '$lib/i18n/t';
  import type { PageData, ActionData } from './$types';
  import { installAgentSchema } from './schema';

  type InstallAgentForm = Infer<typeof installAgentSchema, 'zod4'>;
  type InstallAgentSuperform = SuperValidated<InstallAgentForm, App.Superforms.Message, InstallAgentForm>;

  let { data, form }: { data: PageData; form: ActionData } = $props();

  const org = $derived(data.org);
  const agent = $derived(data.agent);

  function submittedInstall(actionData: ActionData): InstallAgentSuperform | null {
    const candidate = actionData && 'form' in actionData ? actionData.form : null;
    const candidateData = candidate?.data;
    const kind = candidateData && typeof candidateData === 'object' && '_kind' in candidateData
      ? String(candidateData._kind)
      : null;
    return kind === 'installAgent'
      ? candidate as InstallAgentSuperform
      : null;
  }

  const initialInstallForm = untrack(() => submittedInstall(form) ?? data.form);
  const {
    form: installForm,
    errors: installErrors,
    constraints: installConstraints,
    message: installMessage,
    submitting: installSubmitting,
    enhance: installEnhance,
  } = superForm<InstallAgentForm, App.Superforms.Message, InstallAgentForm>(initialInstallForm, {
    validators: zod4Client(installAgentSchema),
    validationMethod: 'oninput',
    scrollToError: 'smooth',
    autoFocusOnError: 'detect',
    clearOnSubmit: 'none',
    onSubmit: () => retireReport(),
  });
  const nameError = $derived($installErrors.name?.[0] ?? null);
  const urnError = $derived($installErrors.urn?.[0] ?? null);
  const appTypeError = $derived($installErrors.appType?.[0] ?? null);
  const installActionError = $derived($installMessage?.type === 'error' ? $installMessage.text : null);

  let existingGeneration = $state(0);
  type InstallDestination = { requestId: number; appId: string; appName: string; appUrn: string | null; agentName: string; agentUrn: string };
  type InstallOutcome = InstallDestination & { confirmed: boolean };
  let pendingGeneration = $state<number | null>(null);
  let inFlightDestinations = $state<Set<string>>(new Set());
  const destinationKey = (appId: string) => JSON.stringify([org.id, agent.id, appId]);
  let existingRefreshFailed = $state<InstallDestination | null>(null);
  const resultGenerations = new WeakMap<object, { generation: number; destination: InstallDestination | null }>();
  let refreshSequence = 0;
  // Each submit gets its own id, so a late-outcome card never shares a key with another card.
  let requestCounter = 0;
  let disposed = false;
  onDestroy(() => { disposed = true; });
  const unconfirmedText = () => t('install.existing.unconfirmed', 'The install could not be confirmed. Check the App’s Agents before trying again.');
  const errorGenerations = new WeakMap<object, number>();
  const existingRequests = new WeakMap<HTMLFormElement, { generation: number; destination: InstallDestination | null; key: string | null }>();
  let completedElsewhere = $state<InstallOutcome[]>([]);
  function retireReport() {
    existingGeneration += 1;
    refreshSequence += 1;
    existingRefreshFailed = null;
    existingMessage.set(undefined);
  }
  const initialExisting = untrack(() => submittedForm(form, 'installExistingApp') as typeof data.formSeeds.existingAppForm | null ?? data.formSeeds.existingAppForm);
  const { form: existingForm, errors: existingErrors, message: existingMessage, enhance: existingEnhance } = superForm(initialExisting, {
    validators: zod4Client(installExistingAppSchema), resetForm: false, clearOnSubmit: 'none',
    applyAction: false, invalidateAll: false,
    onSubmit: ({ formElement, formData, cancel }) => {
      const appId = String(formData.get('appId') ?? '');
      const key = appId ? destinationKey(appId) : null;
      if (key && inFlightDestinations.has(key)) { cancel(); return; }
      if (key) inFlightDestinations = new Set([...inFlightDestinations, key]);
      existingMessage.set(undefined);
      pendingGeneration = existingGeneration;
      const app = apps.find((item) => item.id === appId);
      existingRequests.set(formElement, { generation: existingGeneration, destination: appId ? { requestId: ++requestCounter, appId, appName: app?.name ?? appId, appUrn: app?.urn ?? null, agentName: agent.name, agentUrn: agent.urn } : null, key });
    },
    onResult: async ({ formElement, cancel, result }) => {
      const request = existingRequests.get(formElement);
      if (request && result.type === 'error') errorGenerations.set(result, request.generation);
      const confirmed = request?.destination && result.type === 'success' && result.data?.form?.message?.type === 'success' && result.data.form.message.grantAppId === request.destination.appId;
      if (request?.key) {
        const remaining = new Set(inFlightDestinations);
        remaining.delete(request.key);
        inFlightDestinations = remaining;
      }
      // Superforms throws before onUpdated when an action omits its validation form.
      // Treat that response as unknown and release the current form instead of leaving it pending.
      const returnedForm = (result.type === 'success' || result.type === 'failure') ? result.data?.form : null;
      if (request?.generation === existingGeneration && (result.type === 'success' || result.type === 'failure') &&
          !isExpectedInstallForm(returnedForm, initialExisting.id)) {
        pendingGeneration = null;
        existingMessage.set({ type: 'error', text: unconfirmedText() });
        cancel();
        return;
      }
      if (!request || request.generation !== existingGeneration) {
        const destination = request?.destination;
        if (destination) {
          completedElsewhere = [...completedElsewhere, { ...destination, confirmed: !!confirmed }];
        }
        cancel();
      } else if (result.type === 'redirect') {
        pendingGeneration = null;
        try {
          await applyAction(result);
        } catch {
          if (request?.generation === existingGeneration) {
            existingMessage.set({ type: 'error', text: unconfirmedText() });
          } else if (request?.destination) {
            completedElsewhere = [...completedElsewhere, { ...request.destination, confirmed: false }];
          }
          cancel();
        }
      }
    },
    // Defensive recheck: a destination can change between Superforms callbacks.
    onUpdate: ({ form, formElement, cancel }) => {
      const request = existingRequests.get(formElement);
      if (!request || request.generation !== existingGeneration) cancel();
      else resultGenerations.set(form, request);
    },
    onUpdated: ({ form }) => {
      const request = resultGenerations.get(form);
      if (!request || request.generation !== existingGeneration) return;
      pendingGeneration = null;
      const destination = request.destination;
      if (destination && form.message?.type === 'success' && form.message.grantAppId === destination.appId) {
        const sequence = ++refreshSequence;
        const current = () => !disposed && sequence === refreshSequence && request.generation === existingGeneration;
        // Paint the confirmed result first; the refresh can outlive this form visit.
        void tick().then(() => {
          if (!current()) return;
          void refreshWithDeadline(invalidateAll, () => { if (current()) existingRefreshFailed = destination; })
            .then((refreshed) => { if (current()) existingRefreshFailed = refreshed ? null : destination; });
        });
      }
    },
    onError: ({ result }) => {
      if (errorGenerations.get(result) !== existingGeneration) return;
      pendingGeneration = null;
      existingMessage.set({ type: 'error', text: unconfirmedText() });
    },
  });
  let existing = $state(untrack(() => !!submittedForm(form, 'installExistingApp')));
  let pickerOpen = $state(false);
  let appPickerButton = $state<HTMLButtonElement>();
  let newAppToggle = $state<HTMLButtonElement>();
  let existingToggle = $state<HTMLButtonElement>();
  const dismissLabel = (d: { agentName: string; appName: string }) => t('install.dismiss.label', 'Dismiss notice: {agent} in {app}', { agent: d.agentName, app: d.appName });
  // A dismissal that held focus removes itself; hand focus to a control that survives it.
  async function restoreFocus() {
    await tick();
    (existing ? appPickerButton ?? existingToggle : newAppToggle)?.focus();
  }
  const apps = $derived(data.existingApps ?? []);
  const selectedApp = $derived(apps.find((app) => app.id === $existingForm.appId) ?? null);
  const existingPending = $derived(pendingGeneration === existingGeneration || (!!selectedApp && inFlightDestinations.has(destinationKey(selectedApp.id))));

  let lastTarget = $state(untrack(() => `${org.id}:${agent.id}`));
  $effect(() => {
    const target = `${org.id}:${agent.id}`;
    if (target === lastTarget) return;
    lastTarget = target;
    untrack(() => {
      existingGeneration += 1;
      refreshSequence += 1;
      existingRefreshFailed = null;
      existingForm.set({ ...data.formSeeds.existingAppForm.data });
      existingMessage.set(undefined);
      existingErrors.set({});
      existing = false;
      pickerOpen = false;
    });
  });

  const inputClass =
    'w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 placeholder-zinc-400 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-white dark:placeholder-zinc-500';
</script>

<svelte:head><title>{t('install.page.title-prefix', 'Install')} {agent.name} · {org.name} · Hadron</title></svelte:head>

<div class="space-y-6">
  <div>
    <Breadcrumb items={[
      { label: 'Agents', href: `/app/orgs/${org.id}/agents` },
      { label: agent.name, href: `/app/agents/${agent.id}` },
      { label: t('install.breadcrumb.install', 'Install') },
    ]} />
    <h1 class="mt-2 text-2xl font-bold text-zinc-900 dark:text-white">
      {t('install.heading-prefix', 'Install')} {agent.name}
    </h1>
    <div class="mt-1">
      <Urn value={agent.urn} type="agent" />
    </div>
    {#if agent.description}
      <p class="mt-2 text-sm text-zinc-500">{agent.description}</p>
    {/if}
  </div>

  {#if installActionError}
    <div role="alert" class="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
      {installActionError}
      <LimitActionLink action={$installMessage?.type === 'error' ? $installMessage.action : null} />
    </div>
  {/if}

  <!-- The alert container stays mounted so assistive tech announces the warning when it appears.
       The warning names the install it belongs to and is deliberately kept if the picker then
       points at another App: it stays true of that install until the page refreshes or it is dismissed. -->
  <div role="alert" data-testid="install-refresh-alert">
    {#if existingRefreshFailed}
      <div class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
        <p class="min-w-0 flex-1">{t('install.existing.refresh-failed', '{agent} was installed in {app}, but the page has not refreshed. Reload to see the latest data.', { agent: existingRefreshFailed.agentName, app: existingRefreshFailed.appName })}</p>
        <button type="button" class="min-h-11 min-w-11 underline" data-testid="install-refresh-dismiss" aria-label={dismissLabel(existingRefreshFailed)} onclick={(event) => { const focused = document.activeElement === event.currentTarget; existingRefreshFailed = null; if (focused) void restoreFocus(); }}>{t('common.dismiss', 'Dismiss')}</button>
      </div>
    {/if}
  </div>
  <LiveRegion>
    {#if $existingMessage?.type === 'success' && $existingMessage.grantRequests && $existingMessage.grantAppId}
      <p>{installReportSummary($existingMessage.grantRequests)}</p>
    {/if}
    {#if $existingMessage?.type === 'success' && $existingMessage.grantAppId && !$existingMessage.grantRequests}
      <p>{t('install.report.unavailable', 'The agent was installed, but its grant request report is unavailable.')} <a class="underline" href={`/app/apps/${encodeURIComponent($existingMessage.grantAppId)}/grants`}>{t('install.report.grants-link', 'View grants')}</a></p>
    {/if}
  {#each completedElsewhere as completed (completed.requestId)}
    <div class="rounded-lg border border-zinc-300 p-4 text-sm dark:border-zinc-700">
      <p>{completed.confirmed ? t('install.completed-elsewhere', '{agent} was installed in {app}.', { agent: completed.agentName, app: completed.appName }) : t('install.unconfirmed-elsewhere', 'The install of {agent} in {app} could not be confirmed.', { agent: completed.agentName, app: completed.appName })}</p>
      <div class="mt-1"><Urn value={completed.agentUrn} type="agent" /> {#if completed.appUrn}<Urn value={completed.appUrn} type="app" />{/if}</div>
      {#if completed.confirmed}
        <a class="underline" href={`/app/apps/${encodeURIComponent(completed.appId)}/grants`}>{t('install.report.grants-link', 'View grants')}</a>
      {:else}
        <a class="underline" href={`/app/apps/${encodeURIComponent(completed.appId)}?tab=agents`}>{t('install.report.agents-link', 'Check App agents')}</a>
      {/if}
      <button type="button" class="ml-3 min-h-11 min-w-11 underline" aria-label={dismissLabel(completed)} onclick={(event) => { const focused = document.activeElement === event.currentTarget; completedElsewhere = completedElsewhere.filter((item) => item.requestId !== completed.requestId); if (focused) void restoreFocus(); }}>{t('common.dismiss', 'Dismiss')}</button>
    </div>
  {/each}
  </LiveRegion>
  {#if $existingMessage?.type === 'success' && $existingMessage.grantRequests && $existingMessage.grantAppId}
    <InstallGrantReport report={$existingMessage.grantRequests} appId={$existingMessage.grantAppId} />
  {/if}

  <div role="group" class="flex gap-2" aria-label={t('install.destination', 'Install destination')}>
    <button type="button" bind:this={newAppToggle} aria-pressed={!existing} onclick={() => { if (existing) retireReport(); existing = false; }} class="rounded-md border px-3 py-2 text-sm {!existing ? 'border-indigo-500 text-indigo-600 dark:text-indigo-300' : 'border-zinc-300 text-zinc-600 dark:border-zinc-700 dark:text-zinc-400'}">{t('install.new-app', 'New app')}</button>
    <button type="button" bind:this={existingToggle} aria-pressed={existing} onclick={() => { if (!existing) retireReport(); existing = true; }} class="rounded-md border px-3 py-2 text-sm {existing ? 'border-indigo-500 text-indigo-600 dark:text-indigo-300' : 'border-zinc-300 text-zinc-600 dark:border-zinc-700 dark:text-zinc-400'}">{t('install.existing-app', 'Existing app')}</button>
  </div>
  <div hidden={!existing} class="rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
    {#key existingGeneration}
    <form method="POST" action="?/installExisting" use:existingEnhance novalidate class="space-y-4">
      <input type="hidden" name="_kind" value={$existingForm._kind} />
      <input type="hidden" name="appId" bind:value={$existingForm.appId} />
      <p class="text-sm text-zinc-500 dark:text-zinc-400">{t('install.existing.help', 'Add this agent to an App in this organization.')}</p>
      {#if data.existingAppsFailed}
        <p role="alert" class="text-sm text-red-600 dark:text-red-400">{t('install.existing.load-failed', 'Apps could not be loaded. Reload the page to try again.')}</p>
      {:else}
        {#if selectedApp}
          <div class="min-w-0"><p class="font-medium text-zinc-900 dark:text-white">{selectedApp.name}</p><div class="mt-1"><Urn value={selectedApp.urn} type="app" /></div></div>
        {/if}
        <button type="button" bind:this={appPickerButton} onclick={() => pickerOpen = true} aria-haspopup="dialog" aria-expanded={pickerOpen} class="rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-700 dark:border-zinc-700 dark:text-zinc-300">{selectedApp ? t('install.existing.change', 'Change App') : t('install.existing.choose', 'Choose an App')}</button>
      {/if}
      {#if $existingErrors.appId?.length}<p role="alert" class="text-sm text-red-600 dark:text-red-400">{$existingErrors.appId[0]}</p>{/if}
      <LiveOutcome failed={$existingMessage?.type === 'error'}>
        {#if $existingMessage}<p class="text-sm {$existingMessage.type === 'error' ? 'text-red-600 dark:text-red-400' : 'text-green-700 dark:text-green-300'}">{$existingMessage.text}</p>{/if}
      </LiveOutcome>
      <button type="submit" disabled={!selectedApp || data.existingAppsFailed || existingPending} class="rounded-lg bg-amber-500 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">{existingPending ? t('install.submitting', 'Installing...') : t('install.submit', 'Install')}</button>
    </form>
    {/key}
    <SelectApp {apps} scopeKey={org.id} bind:open={pickerOpen} onselect={(app) => { if (app.id !== $existingForm.appId) retireReport(); $existingForm.appId = app.id; void tick().then(() => appPickerButton?.focus()); }} />
  </div>
  <div hidden={existing}>
  <div class="rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
    <p class="mb-4 text-sm text-zinc-500">
      {t(
        'install.help',
        'Installing this Agent creates an App in your organization. You can mint App Keys and manage the App afterward.',
      )}
    </p>
    <form method="POST" action="?/install" use:installEnhance class="space-y-4" novalidate>
      <input type="hidden" name="_kind" value={$installForm._kind} />
      <div>
        <label for="name" class="mb-1 block text-sm font-medium text-zinc-700 dark:text-zinc-300">
          {t('install.field.name.label', 'App name')}
        </label>
        <input
          id="name"
          type="text"
          name="name"
          bind:value={$installForm.name}
          aria-invalid={!!nameError}
          aria-describedby={nameError ? 'installNameError installNameHelp' : 'installNameHelp'}
          {...$installConstraints.name}
          class="{inputClass} {nameError ? 'border-red-500 focus:border-red-500' : ''}"
        />
        <p id="installNameHelp" class="mt-1 text-xs text-zinc-400">
          {t('install.field.name.help', "Identifies this installation in your org. Defaulted from the Agent's name.")}
        </p>
        {#if nameError}
          <p id="installNameError" role="alert" class="mt-1 text-xs text-red-600 dark:text-red-400">{nameError}</p>
        {/if}
      </div>

      <div>
        <label for="urn" class="mb-1 block text-sm font-medium text-zinc-700 dark:text-zinc-300">
          {t('install.field.urn.label', 'URN')}
        </label>
        <div class="flex items-stretch">
          <span class="inline-flex items-center rounded-l-lg border border-r-0 border-zinc-300 bg-zinc-100 px-3 text-sm text-zinc-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400">
            {org.urn}:
          </span>
          <input
            id="urn"
            type="text"
            name="urn"
            bind:value={$installForm.urn}
            aria-invalid={!!urnError}
            aria-describedby={urnError ? 'installUrnError installUrnHelp' : 'installUrnHelp'}
            {...$installConstraints.urn}
            class="w-full rounded-r-lg border border-zinc-300 bg-white px-3 py-2 font-mono text-sm text-zinc-900 placeholder-zinc-400 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-white dark:placeholder-zinc-500 {urnError ? 'border-red-500 focus:border-red-500' : ''}"
          />
        </div>
        <p id="installUrnHelp" class="mt-1 text-xs text-zinc-400">
          {t('install.field.urn.help', 'Must be unique within your organization.')}
        </p>
        {#if urnError}
          <p id="installUrnError" role="alert" class="mt-1 text-xs text-red-600 dark:text-red-400">{urnError}</p>
        {/if}
      </div>

      <div>
        <label for="appType" class="mb-1 block text-sm font-medium text-zinc-700 dark:text-zinc-300">
          {t('install.field.appType.label', 'App type')}
        </label>
        <select
          id="appType"
          name="appType"
          bind:value={$installForm.appType}
          aria-invalid={!!appTypeError}
          aria-describedby={appTypeError ? 'installAppTypeError installAppTypeHelp' : 'installAppTypeHelp'}
          class="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white {appTypeError ? 'border-red-500 focus:border-red-500' : ''}"
        >
          <option value="WORKSTATION">💻 Workstation</option>
          <option value="CHATBOT">💬 Chatbot</option>
          <option value="AGENT">🤖 Agent</option>
          <option value="AUTOMATION">⚙️ Automation</option>
          <option value="CLOUD">☁️ Cloud</option>
          <option value="IOT">📡 IoT</option>
        </select>
        <p id="installAppTypeHelp" class="mt-1 text-xs text-zinc-400">
          {t('install.field.appType.help', 'Surface the App targets — affects which UX flows apply.')}
        </p>
        {#if appTypeError}
          <p id="installAppTypeError" role="alert" class="mt-1 text-xs text-red-600 dark:text-red-400">{appTypeError}</p>
        {/if}
      </div>

      <!-- 009-install-agent-flow FR-012: install form intentionally omits AI
           configuration (provider/model/key). Inherits from the Agent at
           runtime; App settings are managed after installation. -->

      <div class="flex items-center gap-2 pt-2">
        <button
          type="submit"
          disabled={!$installForm.name.trim() || !$installForm.urn.trim() || $installSubmitting}
          class="rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
          style="background: #fb8500;"
        >
          {$installSubmitting ? t('install.submitting', 'Installing...') : t('install.submit', 'Install')}
        </button>
        <a
          href="/app/orgs/{org.id}/agents"
          class="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
        >
          {t('install.cancel', 'Cancel')}
        </a>
      </div>
    </form>
  </div>
  </div>
</div>
