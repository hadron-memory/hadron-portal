<script lang="ts">
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  import LazyNodesBrowser from '$lib/components/LazyNodesBrowser.svelte';
  import NodeClassSwitch from '$lib/components/NodeClassSwitch.svelte';
  import { CLASS_VIEW_PARAM, resolveClassView, type NodeClassView } from '$lib/node-class-view';
  import FloatingAddButton from '$lib/components/FloatingAddButton.svelte';
  // #266: memory-detail is a tab layout. The layout renders the breadcrumb +
  // header + tab bar; each tab is a sub-route rendered via {@render children()}.
  import { page } from '$app/stores';
  import { goto } from '$app/navigation';
  import Urn from '$lib/components/Urn.svelte';
  import Breadcrumb from '$lib/components/Breadcrumb.svelte';
  import NodeActionsMenu, { type NodeMenuAction } from '$lib/components/NodeActionsMenu.svelte';
  import SelectOrg from '$lib/components/SelectOrg.svelte';
  import { t } from '$lib/i18n/t';
  import ApproveAllDialog from '$lib/components/memory/ApproveAllDialog.svelte';
  import MintDialog from '$lib/components/memory/MintDialog.svelte';
  import { canSeeShares, isSharePrincipal } from '$lib/memory/can-manage-shares';
  import { canAccessMemorySettings, canEditMemorySettings } from '$lib/memory/can-access-settings';
  import { scrollHint } from '$lib/scroll-hint';
  import type { OrgSummary } from '$lib/types';
  import type { LayoutData } from './$types';

  let { data, children }: { data: LayoutData; children: import('svelte').Snippet } = $props();

  const basePath = $derived(`/app/memories/${data.graph.id}`);

  // ── #520: memory actions menu (⋯), mirroring the node-detail page ─────────
  const g = $derived(data.graph);
  // portal#2695: the view the Nodes tab shows. The URL's `class=` wins; else Instructions in a system-class memory and
  // Knowledge in every other. A change goes through the URL, so a link and a reload keep it.
  const classView = $derived(resolveClassView($page.url.searchParams, g.class));
  function pickClassView(view: NodeClassView) {
    const next = new URL($page.url);
    next.searchParams.set(CLASS_VIEW_PARAM, view);
    void goto(`${next.pathname}${next.search}`, { replaceState: true, noScroll: true, keepFocus: true });
  }
  // canDelete mirrors the Settings danger-zone gate (spec 013/034): owner-only
  // classes → the owner; other classes → an org ADMIN/OWNER; agent-system
  // memories are excluded (delete goes through the owning agent). The server
  // resolver is the trust boundary; this only hides the affordance.
  const myMember = $derived(data.org?.members?.find((m) => m.user?.id === data.user?.id));
  const isOwnerOnly = $derived(g.class === 'personal' || g.class === 'private');
  const isStrictOwner = $derived(isOwnerOnly && isSharePrincipal(g, data.user));
  const canDelete = $derived(
    g.class !== 'system' &&
      (isOwnerOnly
        ? isStrictOwner
        : myMember?.role === 'ADMIN' || myMember?.role === 'OWNER'),
  );
  // cloneMemory rejects system + encrypted sources — hide Clone there.
  const cloneable = $derived(g.class !== 'system' && !g.isEncrypted);

  const canAccessSettings = $derived(
    canAccessMemorySettings(g, data.user, !!data.org, data.orgReadFailed === true),
  );
  const impersonating = $derived(data.impersonation != null);
  // Keep Edit aligned with the destination's manage gate without granting
  // node-write actions to a manage-only org admin.
  const canEditSettings = $derived(canEditMemorySettings({
    memory: g,
    user: data.user,
    orgAvailable: !!data.org,
    orgReadFailed: data.orgReadFailed === true,
    canManageMemory: data.canManageMemory === true,
    canWriteMemory: data.canWriteMemory === true,
    impersonating,
    myMember,
  }));
  const readOnly = $derived(impersonating || data.canWriteMemory !== true);
  const memoryActions = $derived<NodeMenuAction[]>([
    { id: 'add-node', label: t('memory-actions.add-node', 'Add node') },
    ...(canEditSettings ? [{ id: 'edit', label: t('memory-actions.edit', 'Edit memory') }] : []),
    ...(cloneable ? [{ id: 'clone', label: t('memory-actions.clone', 'Clone memory') }] : []),
    // #992: system memories hold an agent's own state, not specs to approve.
    // portal#1088 (hadron-server#1637): encrypted memories are never approved.
    ...(g.class !== 'system' && !g.isEncrypted ? [{ id: 'approve-all', label: t('memory-actions.approve-all', 'Approve all nodes') }] : []),
    // #992 slice C: the server refuses encrypted memories outright.
    ...(g.class !== 'system' && !g.isEncrypted ? [{ id: 'mint', label: t('memory-actions.mint', 'Mint nodes') }] : []),
    ...(canDelete ? [{ id: 'delete', label: t('memory-actions.delete', 'Delete memory'), danger: true }] : []),
  ].filter((action) => !impersonating && (!readOnly || action.id === 'clone' || action.id === 'edit' || (action.id === 'delete' && canEditSettings))));

  // Clone dialog — mirrors the node Move dialog: a full target memory URN the
  // user can edit, with a "Select org" button that rewrites the org segment.
  let cloneOpen = $state(false);
  let cloneTarget = $state('');
  let orgPickerOpen = $state(false);
  let cloning = $state(false);
  let cloneError = $state<string | null>(null);

  const bareOrg = (urn: string) => urn.replace(/^hrn:[a-z]+:/, '');
  function memParts(urn: string): { org: string; slug: string } {
    const bare = urn.replace(/^hrn:memory:/, '');
    const i = bare.indexOf('::');
    if (i >= 0) return { org: bare.slice(0, i), slug: bare.slice(i + 2) };
    // Legacy single-`:` URN (hrn:memory:org:slug) — org is the second-to-last
    // segment (mirrors the settings page's legacy parsing). Avoids composing a
    // malformed `::slug-copy` target the server would reject (PR #528 review).
    const parts = bare.split(':');
    return parts.length >= 2
      ? { org: parts[parts.length - 2] ?? '', slug: parts[parts.length - 1] ?? '' }
      : { org: '', slug: bare };
  }

  // #992: Approve all (approveMemoryNodes), in its own dialog component.
  let approveAllOpen = $state(false);
  let mintOpen = $state(false);
  $effect(() => {
    if (!impersonating) return;
    cloneOpen = false;
    orgPickerOpen = false;
    approveAllOpen = false;
    mintOpen = false;
  });
  // Bumped after a confirmed Approve all, so an active server filter in the
  // node list ("Not approved") re-runs instead of listing approved nodes.
  let approvalsVersion = $state(0);

  function onMenuSelect(id: string) {
    if (impersonating) return;
    cloneOpen = false;
    cloneError = null;
    approveAllOpen = false;
    mintOpen = false;
    switch (id) {
      case 'approve-all': approveAllOpen = true; break;
      case 'mint': mintOpen = true; break;
      case 'add-node': goto(`${basePath}/nodes/new`); break;
      // Edit + Delete live on the Settings tab; deep-link so the relevant form
      // opens on arrival (?edit=1 / ?delete=1).
      case 'edit': goto(`${basePath}/settings?edit=1`); break;
      case 'delete': goto(`${basePath}/settings?delete=1`); break;
      case 'clone': {
        const { org, slug } = memParts(g.urn);
        cloneTarget = `${org}::${slug}-copy`;
        cloneOpen = true;
        break;
      }
    }
  }

  function onPickOrg(org: OrgSummary) {
    const { slug } = memParts(cloneTarget.includes('::') ? cloneTarget : g.urn);
    cloneTarget = `${bareOrg(org.urn)}::${slug}`;
  }

  async function submitClone() {
    if (impersonating) return;
    const target = cloneTarget.trim();
    if (!target || cloning) return;
    cloning = true;
    cloneError = null;
    try {
      const res = await fetch(`${basePath}/clone`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetUrn: target }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.memory?.id) {
        cloneError = d.error ?? 'Failed to clone memory';
        return;
      }
      cloneOpen = false;
      goto(`/app/memories/${d.memory.id}`);
    } catch (e) {
      cloneError = e instanceof Error ? e.message : 'Failed to clone memory';
    } finally {
      cloning = false;
    }
  }

  // #260: org context comes from the memory's owning org, which may be one the
  // user isn't a member of (org is then null). Only link the section crumb back
  // to that org's list when the user is a member; otherwise render it as text.
  // #709: always the org's MEMORIES list — this is a memory page whatever the
  // class, and routing an agent system memory's crumb to the Agents grid made
  // the page read as agent chrome (the owning agent is one link below).
  const orgListHref = $derived(
    data.org ? `/app/orgs/${data.org.id}/memories` : undefined,
  );

  // #755 / #709 — an agent's system memory. Lifted out of the markup, where it
  // was already computed as `isAgentSystem`, because the tab list needs it too.
  const isSystemMemory = $derived(data.graph.class === 'system');

  // #668 / #2927: the server's `Memory.canSeeShares`, the same answer the Sharing page gates its list on
  // (hrn:node:hadronmemory.com:specs:cor:dmo:060:08). The tab hides for anyone the server will not show the list to.
  const canShare = $derived(canSeeShares(data.graph));

  const path = $derived($page.url.pathname);
  // Node detail / create pages bring their own chrome — hide the tab layout there
  // (the regex matches /nodes/<id> and /nodes/new).
  const isNodeDetail = $derived(/\/nodes\/[^/]+/.test(path));
  const tabs = $derived([
    { id: 'info', label: t('memory-detail.tab.info', 'Info'), href: `${basePath}/info` },
    { id: 'nodes', label: t('memory-detail.tab.nodes', 'Nodes'), href: `${basePath}/nodes` },
    { id: 'graph', label: t('memory-detail.tab.graph', 'Graph'), href: `${basePath}/graph` },
    // portal#696: the memory's files. Sits next to Nodes/Graph — it's content,
    // not configuration.
    { id: 'assets', label: t('memory-detail.tab.assets', 'Files'), href: `${basePath}/assets` },
    ...(canAccessSettings
      ? [{ id: 'settings' as const, label: t('memory-detail.tab.settings', 'Settings'), href: `${basePath}/settings` }]
      : []),
    // #668 — who this memory is shared with (spec 023 US3 MemoryShare).
    //
    // Offered only to someone who can actually read the share list. The first
    // version of this offered it to everyone, on the reasoning that the page
    // would render the server's refusal — but there IS no refusal to render:
    // `Memory.shares` is non-null and unauthorized callers get `[]`, so the
    // page had nothing to distinguish "not yours" from "shared with nobody"
    // (@codex P1 on #839). A tab whose only honest content is "you cannot see
    // this" is not worth offering.
    //
    // HIDDEN, not removed — `${basePath}/share` still resolves, and still
    // explains itself, for a bookmark or a typed URL. Same shape as the
    // Subscriptions note below.
    //
    // Also hidden on a `system` memory, for the reason Subscriptions is (#755):
    // an agent's system memory is the agent's own configuration store, never a
    // thing a person is granted access to.
    ...(isSystemMemory || !canShare
      ? []
      : [{ id: 'share', label: t('memory-detail.tab.share', 'Sharing'), href: `${basePath}/share` }]),
    { id: 'integrations', label: t('memory-detail.tab.integrations', 'Integrations'), href: `${basePath}/integrations` },
    // #755 — hidden on a `system` memory. An agent's system memory is the
    // agent's own configuration store; nobody subscribes to it, so the tab
    // offered a page with nothing to say.
    //
    // HIDDEN, not removed: `${basePath}/subscriptions` still resolves if
    // someone types or bookmarks it. That is Holger's call on the issue ("just
    // hide the tab") and is recorded here so a later reader does not read the
    // reachable route as an oversight — the honest description of this change
    // is that the tab is not offered, not that the page is gone.
    ...(isSystemMemory
      ? []
      : [{ id: 'subscriptions', label: t('memory-detail.tab.subscriptions', 'Subscriptions'), href: `${basePath}/subscriptions` }]),
    { id: 'usage', label: t('memory-detail.tab.usage', 'Usage'), href: `${basePath}/usage` },
  ]);

  // The active tab is the sub-route's last segment (falls back to nodes).
  // Matched on the ROUTE SUFFIX, not on full-path equality (@codex on #771).
  //
  // `[id]` is a REF: the loader passes `params.id` straight to `memory(ref:)`
  // and `memoryNodes(memoryRef:)`, which accept an id OR a URN. `basePath` is
  // rebuilt from `data.graph.id`, so on a URN-addressed URL no generated href
  // can ever equal `path` — comparing whole paths silently matched nothing.
  //
  // The old `?? 'nodes'` fallback papered over exactly that, and papered badly:
  // it made a URN-addressed /nodes work by accident while making a
  // URN-addressed /settings highlight Nodes and render the node browser over
  // the settings page. Removing the fallback without fixing the comparison
  // would have turned that into a URN-addressed /nodes rendering nothing.
  //
  // The last segment IS the tab id for every tab, so it survives both
  // spellings. `/nodes/<id>` never reaches here — `isNodeDetail` hides the
  // strip — and a memory ref cannot collide with a tab id, since the bare
  // `/app/memories/<ref>` redirects to /info.
  const routeSuffix = $derived(path.replace(/\/+$/, '').split('/').pop() ?? '');
  const activeTab = $derived(tabs.find((tb) => tb.id === routeSuffix)?.id);
</script>

<div class="space-y-4">
  {#if !isNodeDetail}
    {@const isAgentSystem = isSystemMemory}
    <div class="mb-4 flex items-start justify-between gap-4">
      <div class="min-w-0">
        <!-- #709: memory chrome, whatever the class — an agent system memory is
             still a memory. Its agent-ness shows as the single "Owned by agent"
             link below, not as an Agents breadcrumb + an "Agent system:" title. -->
        <Breadcrumb items={[
          { label: 'Memories', href: orgListHref },
          { label: data.graph.name },
        ]} />
        <h1 class="mt-1 text-2xl font-bold text-zinc-900 dark:text-white">
          <span class="text-zinc-400 font-normal">Memory:</span> {data.graph.name}
        </h1>
        <Urn value={data.graph.urn} type="memory" />
        {#if isAgentSystem && data.graph.agent}
          <p class="mt-1 text-xs text-zinc-500">
            Owned by agent
            <a href={`/app/agents/${data.graph.agent.id}`} class="text-indigo-500 hover:underline">{data.graph.agent.name}</a>
          </p>
        {/if}
      </div>
      <!-- #520: ⋯ actions menu (Add node / Edit / Clone / Delete), in the heading row where the
           node-detail page keeps its own, not down on the tab strip. -->
      <div class="shrink-0">
        <NodeActionsMenu
          actions={memoryActions}
          onselect={onMenuSelect}
          label={t('memory-actions.label', 'Memory actions')}
        />
      </div>
    </div>
    <div class="mb-4 flex items-end border-b border-zinc-200 dark:border-zinc-800">
      <!-- #747: the same un-scrollable tab strip #746 fixed on the App detail
           page, on a second page. At 390px these tabs ran 374px past the right
           edge and took the whole layout with them.

           `min-w-0` is load-bearing next to `overflow-x-auto`: this sits in a
           flex row, and without it the flex item
           refuses to shrink below its content and never scrolls.
           `shrink-0 whitespace-nowrap` on each tab is what makes the strip
           SCROLL rather than squash the labels.
           #1086: `scrollHint` fades the edge with more tabs past it and keeps
           the active tab scrolled into view. -->
      <div class="scroll-hint flex min-w-0 gap-0 overflow-x-auto" use:scrollHint={activeTab}>
        {#each tabs as tab (tab.id)}
          <a
            href={tab.href}
            data-active={activeTab === tab.id || undefined}
            class="shrink-0 whitespace-nowrap border-b-2 px-4 py-2 text-sm font-medium transition
              {activeTab === tab.id
                ? 'border-indigo-500 text-indigo-600 dark:text-indigo-400'
                : 'border-transparent text-zinc-500 hover:border-zinc-300 hover:text-zinc-700 dark:text-zinc-400 dark:hover:border-zinc-600 dark:hover:text-zinc-200'}"
          >{tab.label}</a>
        {/each}
      </div>
    </div>
  {/if}

  <!-- #520: Clone dialog — a full target memory URN with a "Select org" button
       (mirrors the node Move dialog). Submits to the memory clone endpoint. -->
  {#if cloneOpen}
    <div class="fixed inset-0 z-40">
      <button type="button" class="absolute inset-0 cursor-default bg-black/20" aria-label={t('memory-actions.clone.close', 'Close clone dialog')} onclick={() => (cloneOpen = false)}></button>
      <div class="absolute right-4 top-24 w-96 rounded-xl border border-zinc-200 bg-white p-4 shadow-xl dark:border-zinc-700 dark:bg-zinc-900">
        <h3 class="mb-2 text-sm font-semibold text-zinc-900 dark:text-white">{t('memory-actions.clone.heading', 'Clone memory')}</h3>
        <label for="cloneTarget" class="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">{t('memory-actions.clone.target-label', 'New memory URN')}</label>
        <input id="cloneTarget" type="text" bind:value={cloneTarget} spellcheck="false"
          class="w-full rounded-lg border border-zinc-300 bg-white px-3 py-1.5 font-mono text-xs text-zinc-900 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-white" />
        <p class="mt-1 text-xs text-zinc-400">
          <span class="font-mono">org::slug</span> — {t('memory-actions.clone.hint', 'copies every node into a new memory. Fails if one already lives there.')}
        </p>
        <button type="button" onclick={() => (orgPickerOpen = true)} aria-haspopup="dialog" aria-expanded={orgPickerOpen}
          class="mt-2 rounded-md border border-zinc-300 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
        >{t('memory-actions.clone.select-org', 'Select org…')}</button>
        {#if cloneError}
          <p class="mt-2 text-xs text-red-500">{cloneError}</p>
        {/if}
        <div class="mt-3 flex items-center gap-2">
          <button type="button" onclick={submitClone}
            disabled={cloning || !cloneTarget.trim() || cloneTarget.trim() === memParts(g.urn).org + '::' + memParts(g.urn).slug}
            class="rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
          >{cloning ? t('memory-actions.clone.cloning', 'Cloning…') : t('memory-actions.clone.submit', 'Clone')}</button>
          <button type="button" onclick={() => (cloneOpen = false)} class="text-sm text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300">{t('memory-actions.clone.cancel', 'Cancel')}</button>
        </div>
      </div>
    </div>
    <SelectOrg orgs={data.navOrgs ?? []} bind:open={orgPickerOpen} onselect={onPickOrg} />
  {/if}

  <!-- #992: Approve all, bound to this memory. -->
  <ApproveAllDialog memory={{ id: g.id, urn: g.urn }} bind:open={approveAllOpen} onapproved={() => approvalsVersion++} />
  <MintDialog memory={{ id: g.id, urn: g.urn }} bind:open={mintOpen} onminted={() => approvalsVersion++} />

  <LiveRegion>
    {#if readOnly}
      <p class="mb-4 text-sm text-zinc-500">{t('memory-detail.read-only', 'Read only — editing is unavailable for this memory.')}</p>
    {/if}
  </LiveRegion>

  <!-- portal#1524 (Holger, 2026-10-31): the layout drains no node list (it
       loaded 44 MB of HTML at 33k nodes, portal#1380) and the Graph is still
       OFF; TopicGraph is kept, disabled. portal#1700: the Nodes tab is back on
       BOUNDED reads only: LazyNodesBrowser reads one page per user action
       through nodes/children and nodes/page, never the whole list.
       MemoryBrowser is not rendered here (it takes a loaded array). -->
  {#if !isNodeDetail && activeTab === 'nodes'}
    <NodeClassSwitch class="mb-3" value={classView} onselect={pickClassView} />
    <!-- A memory, class or viewer change re-keys the browser: cached gated names and late answers belong to that view and viewer. -->
    {#key JSON.stringify([g.id, classView, data.user?.id ?? ''])}
      <div class="pb-14"><LazyNodesBrowser memoryId={g.id} viewerId={data.user?.id ?? ''} schema={g.schema} view={classView} /></div>
    {/key}
    <!-- The same destination as the ⋯ menu's Add node, offered where the nodes are listed. -->
    {#if memoryActions.some((action) => action.id === 'add-node')}
      <FloatingAddButton label={t('memory-actions.add-node', 'Add node')} onclick={() => goto(`${basePath}/nodes/new`)} />
    {/if}
  {/if}
  <LiveRegion data-testid="memory-views-off-region">
    {#if !isNodeDetail && activeTab === 'graph'}
      <p data-testid="memory-views-off" class="mb-4 rounded-lg border border-zinc-200 bg-zinc-50 px-4 py-3 text-sm text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
        {t('memory-detail.views-off', 'The graph view is temporarily off. Open a node by its URL or from a link to it.')}
      </p>
    {/if}
  </LiveRegion>
  {@render children()}
</div>
