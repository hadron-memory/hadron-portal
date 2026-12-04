<script lang="ts">
  import CreatedWithReport from '$lib/components/CreatedWithReport.svelte';
  import { untrack } from 'svelte';
  import LimitActionLink from '$lib/components/LimitActionLink.svelte';
  import { superForm } from 'sveltekit-superforms';
  import { postFailureOnError, postFailureText, type MessageSink } from '$lib/forms/post-failure';
  import { zod4Client } from 'sveltekit-superforms/adapters';
  import Breadcrumb from '$lib/components/Breadcrumb.svelte';
  import Urn from '$lib/components/Urn.svelte';
  import SelectOrg from '$lib/components/SelectOrg.svelte';
  import { t } from '$lib/i18n/t';
  import type { CloneBlocker } from '$lib/agents/clone';
  import type { PageData, ActionData } from './$types';
  import { cloneAgentSchema } from './schema';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  const agent = $derived(data.agent);
  const targets = $derived(data.targets);

  const initial = untrack(() => (form && 'form' in form ? form.form : null) ?? data.form);
  const { form: values, errors, message, submitting, enhance } = superForm(initial, {
    validators: zod4Client(cloneAgentSchema),
    validationMethod: 'oninput',
    clearOnSubmit: 'none',
    resetForm: false,
    // portal#2751: a clone may have gone through, so the copy sends the person to the list of the organization they chose, where it would appear, before a second submit.
    onError: (event?: unknown): void => postFailureOnError((): MessageSink => message, cloneFailureText())(event),
  });

  // The clone lands in the chosen target organization, not the source's, so the copy names that one. Read at failure time.
  function cloneFailureText(): string {
    const target = targets.find((x) => x.id === $values.target);
    const checkIn = target ? t('form.agent-clone.check-in-target', "{org}'s agents list", { org: target.name }) : t('form.agent-clone.check-in', "the chosen organization's agents list");
    return postFailureText({ kind: 'create', what: t('form.agent-clone.unconfirmed', 'the clone'), checkIn });
  }

  let pickerOpen = $state(false);

  // A [id] route reuses this component when the reader moves to another Agent's
  // clone page: re-seed the form and drop the previous Agent's banner/errors.
  let lastAgentId = $state(untrack(() => data.agent.id));
  $effect(() => {
    const id = data.agent.id;
    if (id === lastAgentId) return;
    lastAgentId = id;
    untrack(() => {
      values.set({ ...data.form.data });
      message.set(undefined);
      errors.set({});
      pickerOpen = false;
    });
  });
  const selected = $derived(targets.find((o) => o.id === $values.target) ?? null);
  const blockers = $derived<CloneBlocker[]>(
    (form && 'blockers' in form ? (form.blockers as CloneBlocker[] | undefined) : undefined) ?? [],
  );
  const targetError = $derived($errors.target?.[0] ?? null);
  const nameError = $derived($errors.name?.[0] ?? null);
  const slugError = $derived($errors.slug?.[0] ?? null);
  const actionError = $derived($message?.type === 'error' ? $message.text : null);
  // portal#2979: the clone exists and its grant-requests report is on screen.
  const created = $derived($message?.createdHref ? $message : null);

  const inputClass =
    'w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 placeholder-zinc-400 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-white dark:placeholder-zinc-500';

  // What the clone does NOT carry over (the S1 contract). Linked memories stay links.
  const notCopied = [
    t('agent.clone.not-copied.grants', 'Grants and subscriptions'),
    t('agent.clone.not-copied.installs', 'App installs'),
    t('agent.clone.not-copied.secrets', 'Secrets and key material'),
    t('agent.clone.not-copied.ai', 'AI service configuration'),
    t('agent.clone.not-copied.app-memories', 'App-scoped memories'),
  ];
</script>

<svelte:head><title>{t('agent.clone.title-prefix', 'Clone')} {agent.name} · Hadron</title></svelte:head>

<div class="space-y-6">
  <div>
    <Breadcrumb items={[
      { label: 'Agents', href: '/app/agents' },
      { label: agent.name, href: `/app/agents/${agent.id}` },
      { label: t('agent.clone.breadcrumb', 'Clone') },
    ]} />
    <h1 class="mt-2 text-2xl font-bold text-zinc-900 dark:text-white">
      {t('agent.clone.heading-prefix', 'Clone')} {agent.name}
    </h1>
    <div class="mt-1"><Urn value={agent.urn} type="agent" /></div>
  </div>

  <CreatedWithReport outcome={created?.grantOutcome} done={created?.text} href={created?.createdHref} openLabel={t('agent.clone.open', 'Open Agent')} />

  <div class="rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900" hidden={!!created}>
    <p class="text-sm text-zinc-600 dark:text-zinc-400">
      {t('agent.clone.help', 'Cloning creates a new private Agent in the organization you choose, with its own copy of this Agent’s system memory. Linked memories stay links; they are not copied.')}
    </p>
    <div class="mt-3 text-sm text-zinc-600 dark:text-zinc-400">
      <p class="font-medium text-zinc-800 dark:text-zinc-200">{t('agent.clone.not-copied.heading', 'Not copied')}</p>
      <ul class="mt-1 list-disc pl-5">
        {#each notCopied as item (item)}<li>{item}</li>{/each}
      </ul>
    </div>

    {#if actionError}
      <div role="alert" class="mt-4 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
        <p>{actionError}</p>
        <LimitActionLink action={$message?.type === 'error' ? $message.action : null} />
        {#if blockers.length}
          <ul class="mt-2 list-disc pl-5">
            {#each blockers as b, i (i)}
              <li>
                <span class="font-mono">{b.code}</span> × {b.count}
                {#each b.subjects as s (s.position)}
                  <span class="ml-2">{t('agent.clone.blocker.position', 'item {position}', { position: s.position + 1 })}{#if s.name}: {s.name}{/if}</span>
                {/each}
              </li>
            {/each}
          </ul>
        {/if}
      </div>
    {/if}

    {#if targets.length === 0}
      <p class="mt-4 text-sm text-zinc-500">
        {t('agent.clone.no-targets', 'You do not administer an organization to clone into.')}
      </p>
    {:else}
      <form method="POST" use:enhance novalidate class="mt-4 space-y-4">
        <div>
          <span id="clone-target-label" class="mb-1 block text-sm font-medium text-zinc-700 dark:text-zinc-300">
            {t('agent.clone.target.label', 'Target organization')}
          </span>
          <input type="hidden" name="target" bind:value={$values.target} />
          {#if selected}
            <div class="min-w-0">
              <p class="font-medium text-zinc-900 dark:text-white">{selected.name}</p>
              <div class="mt-1"><Urn value={selected.urn} type="org" /></div>
            </div>
          {/if}
          <button
            id="clone-target"
            type="button"
            onclick={() => (pickerOpen = true)}
            aria-haspopup="dialog"
            aria-expanded={pickerOpen}
            aria-describedby={targetError ? 'clone-target-error' : undefined}
            class="mt-2 rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-700 dark:border-zinc-700 dark:text-zinc-300"
          >{selected ? t('agent.clone.target.change', 'Change') : t('agent.clone.target.choose', 'Choose organization')}</button>
          {#if targetError}<p id="clone-target-error" role="alert" class="mt-1 text-xs text-red-600 dark:text-red-400">{targetError}</p>{/if}
        </div>

        <div>
          <label for="clone-name" class="mb-1 block text-sm font-medium text-zinc-700 dark:text-zinc-300">
            {t('agent.clone.name.label', 'Name (optional)')}
          </label>
          <input
            id="clone-name"
            type="text"
            name="name"
            maxlength="200"
            bind:value={$values.name}
            aria-invalid={!!nameError}
            aria-describedby={nameError ? 'clone-name-error clone-name-help' : 'clone-name-help'}
            class={inputClass}
          />
          <p id="clone-name-help" class="mt-1 text-xs text-zinc-400">{t('agent.clone.name.help', 'Leave blank to use the server’s default name.')}</p>
          {#if nameError}<p id="clone-name-error" role="alert" class="mt-1 text-xs text-red-600 dark:text-red-400">{nameError}</p>{/if}
        </div>

        <div>
          <label for="clone-slug" class="mb-1 block text-sm font-medium text-zinc-700 dark:text-zinc-300">
            {t('agent.clone.slug.label', 'URN slug (optional)')}
          </label>
          <input
            id="clone-slug"
            type="text"
            name="slug"
            maxlength="200"
            bind:value={$values.slug}
            aria-invalid={!!slugError}
            aria-describedby={slugError ? 'clone-slug-error clone-slug-help' : 'clone-slug-help'}
            class="{inputClass} font-mono"
          />
          <p id="clone-slug-help" class="mt-1 text-xs text-zinc-400">{t('agent.clone.slug.help', 'Leave blank to derive it from the name.')}</p>
          {#if slugError}<p id="clone-slug-error" role="alert" class="mt-1 text-xs text-red-600 dark:text-red-400">{slugError}</p>{/if}
        </div>

        <button type="submit" disabled={$submitting} class="rounded-lg bg-amber-500 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
          {$submitting ? t('agent.clone.submitting', 'Cloning...') : t('agent.clone.submit', 'Clone Agent')}
        </button>
        <a href={`/app/agents/${encodeURIComponent(agent.id)}`} class="ml-3 text-sm text-zinc-600 hover:underline dark:text-zinc-400">{t('agent.clone.cancel', 'Cancel')}</a>
      </form>
      <SelectOrg orgs={targets} bind:open={pickerOpen} onselect={(o) => { $values.target = o.id; }} />
    {/if}
  </div>
</div>
