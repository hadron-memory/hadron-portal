<script lang="ts">
  import { tick, untrack, type Snippet } from 'svelte';
  import { superForm, type Infer, type SuperValidated } from 'sveltekit-superforms';
  import { zod4Client } from 'sveltekit-superforms/adapters';
  import DataTable from '$lib/components/table/DataTable.svelte';
  import LiveOutcome from '$lib/components/LiveOutcome.svelte';
  import SelectMemory from '$lib/components/SelectMemory.svelte';
  import Urn from '$lib/components/Urn.svelte';
  import { createSvelteTable } from '$lib/table/createSvelteTable.svelte';
  import { makeGlobalFilterFn } from '$lib/table/global-filter';
  import type { PortalColumnDef } from '$lib/table/features';
  import { failedSubmission, submittedForm } from '$lib/forms/submitted-form';
  import { t } from '$lib/i18n/t';
  import { type AppMemoryRow, type AttachableMemory, type AttachMemoryMessage, type OwnMemoryClass, type OwnMemoryMessage } from './app-memories';
  import { ATTACHABLE_PAGE_SIZE, type AttachableFailure } from './attachable-page';
  import type { AttachableRead } from './attachable/+server';
  import AppMemoryAddDialog from './AppMemoryAddDialog.svelte';
  import AppMemoryDetachDialog from './AppMemoryDetachDialog.svelte';
  import { postFailureOnError, postFailureText, type MessageSink } from '$lib/forms/post-failure';
  import { attachAppMemorySchema, createOwnAppMemorySchema, detachAppMemorySchema } from './schema';
  type AttachFields = Infer<typeof attachAppMemorySchema, 'zod4'>;
  type OwnFields = Infer<typeof createOwnAppMemorySchema, 'zod4'>;
  type DetachFields = Infer<typeof detachAppMemorySchema, 'zod4'>;
  let { memories, attachedWithheld = false, attachedFailed = false, appId, agentId, hasAgent, canCreate, attachForm, detachForm, ownForm, ownClasses = null, result, createOpen = $bindable(false), create }: {
    memories: AppMemoryRow[] | null;
    /** portal#2859: the server withholds the App's attached memories from this caller; the scope's own rows still show. */
    attachedWithheld?: boolean;
    attachedFailed?: boolean;
    appId: string;
    // The installed Agent a memory is added through: the App's primary one.
    agentId: string | null;
    // Whether an Agent is installed: only creating a new memory needs one. Linking an existing memory does not.
    hasAgent: boolean;
    // Whether to OFFER creating a new memory (null: unknown, offered not). The server's gate stays the authority.
    canCreate: boolean | null;
    attachForm: SuperValidated<AttachFields, AttachMemoryMessage>;
    detachForm: SuperValidated<DetachFields, AttachMemoryMessage>;
    ownForm: SuperValidated<OwnFields, OwnMemoryMessage>;
    // The classes the server says this viewer may still create for themselves (App.viewerAppUserMemoryClasses), as is.
    ownClasses?: OwnMemoryClass[] | null;
    result: unknown;
    // Set when the user asks for a new memory; the form then shows below the list.
    createOpen?: boolean;
    create?: Snippet;
  } = $props();

  // Which form's result the outcome region shows: the one submitted last. Each superForm clears only its own message,
  // so showing the first message set would let an old result hide a newer refusal (portal#2680 blind review).
  type Outcome = 'attach' | 'own' | 'detach';
  let lastOutcome = $state<Outcome>(untrack(() => submittedForm(result, 'detachAppMemory') ? 'detach' : submittedForm(result, 'createOwnAppMemory') ? 'own' : 'attach'));
  const submitted = (which: Outcome) => () => { lastOutcome = which; };

  let search = $state('');
  const columns: PortalColumnDef<AppMemoryRow>[] = [
    { accessorKey: 'name', header: t('app.memory.name', 'Name'), enableHiding: false, size: 300 },
    { accessorKey: 'class', header: t('app.memory.class', 'Class'), size: 140 },
    { id: 'actions', header: t('app.memory.actions', 'Actions'), enableSorting: false, enableHiding: false, size: 110 },
  ];
  const table = createSvelteTable<AppMemoryRow>({
    get data() { return memories ?? []; }, columns,
    globalFilterFn: makeGlobalFilterFn<AppMemoryRow>({}, { name: row => row.urn }),
    enableColumnResizing: true, columnResizeMode: 'onChange',
    state: { get globalFilter() { return search; } },
    onGlobalFilterChange: u => { search = typeof u === 'function' ? u(search) : u; },
    initialState: { pagination: { pageIndex: 0, pageSize: 10 } },
  });

  // Linking an EXISTING memory: pick any memory the user can read, then submit the attach.
  const { form, message, enhance, submit, submitting } = superForm(untrack(() => {
    const submitted = submittedForm<AttachFields>(result, 'attachAppMemory') as SuperValidated<AttachFields, AttachMemoryMessage> | null;
    return (failedSubmission<AttachFields>(result, 'attachAppMemory') as SuperValidated<AttachFields, AttachMemoryMessage> | null) ?? { ...attachForm, message: submitted?.message };
  }), {
    validators: zod4Client(attachAppMemorySchema), invalidateAll: 'force', resetForm: true, onSubmit: submitted('attach'),
    // A POST that never reached the server (kit hands `{ type: 'error' }` for a rejected fetch). Superforms' default
    // `onError` RETHROWS it before the submit completes: the form then stays "submitting", the `attach()` guard below
    // returns for every later pick, and nothing is shown (portal#2691). Say what happened instead, in the copy the
    // server's own unknown-failure answer uses; the transport error's text is never shown.
    onError: () => { message.set({ type: 'error', text: t('app.memory.attach-failed', 'Could not add the memory. Please try again.') }); },
  });

  // Removing a link: one memory, after a confirmation. The server decides who may and answers a link already gone with success.
  const { form: detachValues, message: detachMessage, enhance: detachEnhance, submit: detachSubmit, submitting: detachSubmitting } = superForm(untrack(() => {
    const submitted = submittedForm<DetachFields>(result, 'detachAppMemory') as SuperValidated<DetachFields, AttachMemoryMessage> | null;
    return (failedSubmission<DetachFields>(result, 'detachAppMemory') as SuperValidated<DetachFields, AttachMemoryMessage> | null) ?? { ...detachForm, message: submitted?.message };
  }), { validators: zod4Client(detachAppMemorySchema), invalidateAll: 'force', resetForm: true, onSubmit: submitted('detach'),
    // portal#2751: the default onError rethrows a POST that never got an answer; say the outcome is unknown instead.
    onError: postFailureOnError((): MessageSink => detachMessage, postFailureText({ kind: 'change', what: t('app.memory.detach-unconfirmed', 'the memory was detached') })),
  });
  let pendingDetach = $state<AppMemoryRow | null>(null);
  async function detach() {
    // Close first, synchronously: a second press on Confirm finds nothing pending, so the memory posts once.
    const row = pendingDetach;
    if (!row || $detachSubmitting) return;
    pendingDetach = null;
    $detachValues.memoryId = row.id;
    await tick();
    detachSubmit();
  }

  // Creating the viewer's OWN memory: the class is the only choice, the server names it and decides every outcome.
  const { form: ownValues, message: ownMessage, enhance: ownEnhance, submit: ownSubmit, submitting: ownSubmitting } = superForm(untrack(() => {
    const submitted = submittedForm<OwnFields>(result, 'createOwnAppMemory') as SuperValidated<OwnFields, OwnMemoryMessage> | null;
    return (failedSubmission<OwnFields>(result, 'createOwnAppMemory') as SuperValidated<OwnFields, OwnMemoryMessage> | null) ?? { ...ownForm, message: submitted?.message };
  }), { validators: zod4Client(createOwnAppMemorySchema), invalidateAll: 'force', resetForm: true, onSubmit: submitted('own'),
    // portal#2751: a create may have gone through, so the copy sends the person to the list before a second submit.
    onError: postFailureOnError((): MessageSink => ownMessage, postFailureText({ kind: 'create', what: t('app.memory.own-unconfirmed', 'your memory'), checkIn: t('app.memory.check-in', 'the memories list') })),
  });
  async function createOwn(memoryClass: OwnMemoryClass) {
    if (!agentId || $ownSubmitting) return;
    $ownValues.memoryClass = memoryClass;
    $ownValues.agentId = agentId;
    await tick();
    chooserOpen = false;
    ownSubmit();
  }

  let chooserOpen = $state(false);
  let pickerOpen = $state(false);
  let candidates = $state<AttachableMemory[]>([]);
  let candidatesTotal = $state(0);
  let candidatesLoading = $state(false);
  let candidatesError = $state<AttachableFailure | null>(null);
  let candidatesQuery = '';
  let candidatesPage = 0;
  // Latest-wins: a late answer for an earlier search or page must not overwrite what the user is now looking at.
  let candidatesRequest = 0;
  async function loadCandidates() {
    const mine = ++candidatesRequest;
    candidatesLoading = true; candidatesError = null;
    try {
      const params = new URLSearchParams({ q: candidatesQuery, offset: String(candidatesPage * ATTACHABLE_PAGE_SIZE) });
      const res = await fetch(`/app/apps/${encodeURIComponent(appId)}/attachable?${params}`);
      const body = (res.ok || res.status === 401 ? ((await res.json()) as AttachableRead) : { kind: 'failed' as const, code: 'FAILED' as const });
      if (mine !== candidatesRequest) return;
      if (body.kind === 'ok') { candidates = body.memories; candidatesTotal = body.total; } else { candidates = []; candidatesTotal = 0; candidatesError = body.code; }
    } catch {
      if (mine === candidatesRequest) { candidates = []; candidatesTotal = 0; candidatesError = 'FAILED'; }
    } finally {
      if (mine === candidatesRequest) candidatesLoading = false;
    }
  }
  // The server's own words for why it refused; no other text reaches the page.
  const candidatesMessage = $derived(
    candidatesError === 'FORBIDDEN' ? t('app.memory.attach-forbidden', 'Only a member of this App, signed in as themselves, can add a memory.')
    : candidatesError === 'APP_UNINSTALLED' ? t('app.memory.app-uninstalled', 'This App is uninstalled. Reinstall it to add a memory.')
    : candidatesError === 'UNAUTHENTICATED' ? t('app.memory.sign-in', 'Sign in again to add a memory.')
    : candidatesError ? t('app.memory.candidates-failed', 'Could not load your memories. Please try again.') : null,
  );
  // The picker opens at once on an empty first page; the server answers the first search.
  function chooseExisting() {
    candidates = []; candidatesTotal = 0; candidatesQuery = ''; candidatesPage = 0;
    chooserOpen = false; pickerOpen = true;
    void loadCandidates();
  }
  $effect(() => { if (!pickerOpen) candidatesRequest++; });
  async function attach(memory: { id: string }) {
    // One attach at a time: a second pick while the first is in flight would link the same memory twice.
    if ($submitting) return;
    $form.memoryId = memory.id;
    // The hidden inputs take their values from the store on the next flush; submitting before it would post the
    // previous pick, or nothing.
    await tick();
    submit();
  }
  function chooseNew() { chooserOpen = false; createOpen = true; }
</script>
{#snippet addButton()}
  <button type="button" onclick={() => { chooserOpen = true; }} aria-haspopup="dialog" aria-expanded={chooserOpen || pickerOpen} data-testid="app-memory-add"
    class="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800">{t('app.memory.add-button', 'Add memory')}</button>
{/snippet}
<section class="mb-6 space-y-4">
  {#if attachedWithheld}
    <p data-testid="app-memory-attached-withheld" class="text-sm text-zinc-500 dark:text-zinc-400">{t('app.memory.attached-withheld', 'Attached memories are not shown to you.')}</p>
  {/if}
  {#if attachedFailed && !attachedWithheld}
    <p role="alert" data-testid="app-memory-attached-failed" class="text-sm text-red-600 dark:text-red-400">{t('app.memory.attached-failed', 'Could not load the memories attached to this App, so the list may be incomplete. Reload to try again.')}</p>
  {/if}
  {#if memories === null}
    <div class="flex flex-wrap items-center gap-3">
      <p role="alert" class="text-sm text-red-600 dark:text-red-400">{t('app.memory.load-failed', 'Could not load this App’s memories. Reload to try again.')}</p>
      {@render addButton()}
    </div>
  {:else if memories.length === 0}
    <div class="flex flex-wrap items-center gap-3">
      <p class="text-sm text-zinc-500 dark:text-zinc-400">{t('app.memory.empty', 'No App memories to show.')}</p>
      {@render addButton()}
    </div>
  {:else}
    <DataTable {table} listKey="app-memories" bind:globalFilter={search} searchPlaceholder={t('app.memory.search', 'Search App memories')} searchAriaLabel={t('app.memory.search', 'Search App memories')} footerStart={addButton}>
      {#snippet cell(cell, memory)}
        {#if cell.column.id === 'name'}
          <a href="/app/memories/{memory.id}" class="font-medium text-indigo-600 hover:underline dark:text-indigo-300">{memory.name}</a>
          {#if memory.link && !memory.link.active}
            <span data-testid="app-memory-inactive" class="ml-2 rounded border border-amber-500 px-1.5 py-0.5 text-xs text-amber-800 dark:border-amber-400 dark:text-amber-200">{t('app.memory.inactive', 'Inactive')}</span>
          {/if}
          <div class="mt-1"><Urn value={memory.urn} type="memory" size={10} /></div>
          {#if memory.link && !memory.link.active}
            <p data-testid="app-memory-inactive-help" class="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{t('app.memory.inactive-help', 'This attachment does not count right now. It counts again by itself when the reason ends.')}</p>
          {/if}
        {:else if cell.column.id === 'actions'}
          {#if memory.link}
            <button type="button" data-testid="app-memory-detach" aria-label={t('app.memory.detach-aria', 'Detach {name}', { name: memory.name })} onclick={() => { pendingDetach = memory; }}
              class="rounded-lg border border-zinc-300 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800">{t('app.memory.detach-button', 'Detach')}</button>
          {/if}
        {:else}{memory.class}{/if}
      {/snippet}
    </DataTable>
  {/if}
  <!-- #2688 item 5 (hadron-server#5411): attaching is not reading. The
       Inactive badge on a row still says whether the link would count; a run
       or a key reads the memory only through a read grant the App holds. -->
  <p class="text-xs text-zinc-500 dark:text-zinc-400">{t('app.memory.attach-gives-no-read', 'Attaching a memory does not give this App read access. A run or a key reads it only through a read grant the App holds.')}</p>
  <!-- The outcome of adding an existing memory, beside the list it changed. -->
  <LiveOutcome failed={(lastOutcome === 'own' ? $ownMessage : lastOutcome === 'detach' ? $detachMessage : $message)?.type === 'error'}>
    {#if lastOutcome === 'own' && $ownMessage}
      <div class="text-sm {$ownMessage.type === 'error' ? 'text-red-600 dark:text-red-400' : 'text-green-700 dark:text-green-300'}">
        <p>{$ownMessage.text}</p>
        {#if $ownMessage.type === 'success' && $ownMessage.created}
          <a href="/app/memories/{encodeURIComponent($ownMessage.created.id)}" class="mt-1 inline-block font-medium text-indigo-600 hover:underline dark:text-indigo-300">{$ownMessage.created.name}</a>
          <div class="mt-1"><Urn value={$ownMessage.created.urn} type="memory" size={10} /></div>
        {/if}
      </div>
    {:else if lastOutcome === 'detach' && $detachMessage}
      <p class="text-sm {$detachMessage.type === 'error' ? 'text-red-600 dark:text-red-400' : 'text-green-700 dark:text-green-300'}">{$detachMessage.text}</p>
    {:else if lastOutcome === 'attach' && $message}
      <p class="text-sm {$message.type === 'error' ? 'text-red-600 dark:text-red-400' : 'text-green-700 dark:text-green-300'}">{$message.text}</p>
    {/if}
  </LiveOutcome>
  {#if createOpen && create}{@render create()}{/if}
</section>
<form method="POST" action="?/attachMemory" use:enhance class="hidden">
  <input type="hidden" name="_kind" value="attachAppMemory" />
  <input type="hidden" name="memoryId" value={$form.memoryId} />
</form>
<form method="POST" action="?/detachMemory" use:detachEnhance class="hidden">
  <input type="hidden" name="_kind" value="detachAppMemory" />
  <input type="hidden" name="memoryId" value={$detachValues.memoryId} />
</form>
{#if pendingDetach}
  <AppMemoryDetachDialog memory={pendingDetach} onconfirm={detach} oncancel={() => { pendingDetach = null; }} />
{/if}
<form method="POST" action="?/createOwnMemory" use:ownEnhance class="hidden">
  <input type="hidden" name="_kind" value="createOwnAppMemory" />
  <input type="hidden" name="memoryClass" value={$ownValues.memoryClass} />
  <input type="hidden" name="agentId" value={$ownValues.agentId} />
</form>
<AppMemoryAddDialog bind:open={chooserOpen} hasAgent={hasAgent && agentId !== null} {canCreate} {ownClasses} onown={createOwn} onexisting={chooseExisting} onnew={chooseNew} />
<SelectMemory bind:open={pickerOpen} memories={candidates} onselect={attach}
  remote={{ total: candidatesTotal, pageSize: ATTACHABLE_PAGE_SIZE, loading: candidatesLoading, error: candidatesMessage,
    onquery: (q) => { candidatesQuery = q; candidatesPage = 0; void loadCandidates(); },
    onpage: (i) => { candidatesPage = i; void loadCandidates(); },
    onretry: () => { void loadCandidates(); } }}
  placeholder={t('app.memory.pick-placeholder', 'Search memories by name or URN...')} />
