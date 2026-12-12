<script lang="ts">
  import DoorGrantReport from '$lib/components/DoorGrantReport.svelte';
  import LiveRegion from '$lib/components/LiveRegion.svelte';
  import AgentLifecycle from './AgentLifecycle.svelte';
  import AgentOpenTaskLimit from './AgentOpenTaskLimit.svelte';
  import TabRow from '$lib/components/TabRow.svelte';
  import BootProvenance from '$lib/components/BootProvenance.svelte';
  import AgentMemberRolesEditor from './AgentMemberRolesEditor.svelte';
  import BootPromptSource from './BootPromptSource.svelte';
  import BootApproveOwner from './BootApproveOwner.svelte';
  import StartBootSource from './StartBootSource.svelte';
  import AgentInheritanceSettings from '$lib/components/AgentInheritanceSettings.svelte';
  import AgentExtendedBy from '$lib/components/AgentExtendedBy.svelte';
  import type { NodeMenuAction } from '$lib/components/NodeActionsMenu.svelte';
  import AgentDefinitions from '$lib/components/AgentDefinitions.svelte';
  import { tick, untrack } from 'svelte';
  import { superForm, type Infer, type SuperValidated } from 'sveltekit-superforms';
  import { zod4Client } from 'sveltekit-superforms/adapters';
  import type { PortalColumnDef } from '$lib/table/features';
  import { createSvelteTable } from '$lib/table/createSvelteTable.svelte';
  import DataTable from '$lib/components/table/DataTable.svelte';
  import Urn from '$lib/components/Urn.svelte';
  import NodeActionsMenu from '$lib/components/NodeActionsMenu.svelte';
  import { enhance } from '$app/forms';
  import Breadcrumb from '$lib/components/Breadcrumb.svelte';
  import AgentNodesTab from './AgentNodesTab.svelte';
  import { AgentNodesFeed } from '$lib/agent-nodes-feed.svelte';
  import { RetryFocus } from '$lib/retry-focus.svelte';
  import { SystemNodeBodies } from '$lib/system-node-bodies.svelte';
  import NodeTable, { type NodeRow } from '$lib/components/NodeTable.svelte';
  import AiServiceConfigSection from '$lib/components/AiServiceConfigSection.svelte';
  import { aiConfigCanManage } from '$lib/ai-config-manage';
  import AgentTickerTemplatesPanel from '$lib/components/tickers/AgentTickerTemplatesPanel.svelte';
  import SelectMemory from '$lib/components/SelectMemory.svelte';
  import SelectOrg from '$lib/components/SelectOrg.svelte';
  import { submittedForm } from '$lib/forms/submitted-form';
  import { memberRolesSeedFor } from './member-roles-form-id';
  import { t } from '$lib/i18n/t';
  import { postFailureOnError, postFailureText, type MessageSink } from '$lib/forms/post-failure';
  import { eligibleCloneTargets, showCloneEntry } from '$lib/agents/clone';
  import BootPromptPointer from '$lib/components/BootPromptPointer.svelte';
  import { pointerResultFor, type PointerResult } from '$lib/boot-prompt-pointer';
  import { composeNodeUrn } from '$lib/urn/compose-node-urn';
  import type { MemoryNode, OrgSummary } from '$lib/types';
  import type { PageData, ActionData } from './$types';
  import {
    addAgentMemorySchema,
    agentRegisterDefaultsSchema,
    agentResetContextSchema,
    updateAgentMemberRolesSchema,
    agentSettingsSchema,
    deleteAgentSchema,
    removeAgentMemorySchema,
    updateAgentMemoryRoleSchema,
  } from './schema';

  type AgentSettingsForm = Infer<typeof agentSettingsSchema, 'zod4'>;
  type AgentRegisterDefaultsForm = Infer<typeof agentRegisterDefaultsSchema, 'zod4'>;
  type AgentResetContextForm = Infer<typeof agentResetContextSchema, 'zod4'>;
  type AddAgentMemoryForm = Infer<typeof addAgentMemorySchema, 'zod4'>;
  type UpdateAgentMemoryRoleForm = Infer<typeof updateAgentMemoryRoleSchema, 'zod4'>;
  type RemoveAgentMemoryForm = Infer<typeof removeAgentMemorySchema, 'zod4'>;
  type DeleteAgentForm = Infer<typeof deleteAgentSchema, 'zod4'>;
  type AgentSettingsSuperform = SuperValidated<AgentSettingsForm, App.Superforms.Message, AgentSettingsForm>;
  type AgentMemberRolesForm = Infer<typeof updateAgentMemberRolesSchema, 'zod4'>;
  type AgentMemberRolesSuperform = SuperValidated<AgentMemberRolesForm, App.Superforms.Message, AgentMemberRolesForm>;
  type AgentRegisterDefaultsSuperform = SuperValidated<AgentRegisterDefaultsForm, App.Superforms.Message, AgentRegisterDefaultsForm>;
  type AgentResetContextSuperform = SuperValidated<AgentResetContextForm, App.Superforms.Message, AgentResetContextForm>;
  type AddAgentMemorySuperform = SuperValidated<AddAgentMemoryForm, App.Superforms.Message, AddAgentMemoryForm>;
  type UpdateAgentMemoryRoleSuperform = SuperValidated<UpdateAgentMemoryRoleForm, App.Superforms.Message, UpdateAgentMemoryRoleForm>;
  type RemoveAgentMemorySuperform = SuperValidated<RemoveAgentMemoryForm, App.Superforms.Message, RemoveAgentMemoryForm>;
  type DeleteAgentSuperform = SuperValidated<DeleteAgentForm, App.Superforms.Message, DeleteAgentForm>;

  // #713: one row of the Bundled agents grid. `via` names what bundles it —
  // the App it is co-installed in, or "Import" for an AgentImport edge.
  interface BundledAgentRow {
    id: string;
    name: string;
    urn: string;
    description: string | null;
    personaRole: string | null;
    via: string;
  }

  let { data, form }: { data: PageData; form: ActionData } = $props();
  // Platform roles (ADMIN, OWNER), not the organization roles the same words name elsewhere on this page.
  const viewerIsPlatformAdmin = $derived(!!(data.user?.roles?.includes('ADMIN') || data.user?.roles?.includes('OWNER')));
  const agent = $derived(data.agent);
  const org = $derived(data.org);
  // #647: the "Agents" list this agent belongs to — the org grid for an org
  // agent, the personal "My agents" list for a user-owned (org-less) one. Since
  // /app/agents stopped redirecting org members to their org grid, org-agent
  // exits (breadcrumb, delete) must target the org list explicitly.
  const agentsHref = $derived(org ? `/app/orgs/${org.id}/agents` : '/app/agents');
  // #636/#710: the edit form shows the agent's URN prefix — everything before
  // the final ':' slug segment of the AGENT's own URN. Using the org URN here
  // (the old org branch) rendered the wrong resource type: `hrn:org:acme.com:`
  // in front of a slug that composes an `hrn:agent:acme.com:` URN.
  const urnPrefix = $derived(agent.urn.slice(0, Math.max(0, agent.urn.lastIndexOf(':'))));
  const orgSystemMemories = $derived((data as any).orgSystemMemories ?? []);
  // Apps this agent is installed into (built server-side from the AppAgent join).
  const installedApps = $derived(
    (data as { installedApps?: Array<{ id: string; name: string; urn: string; orgId: string }> })
      .installedApps ?? [],
  );
  // The loader reads the Apps list in two calls; a failed call is not an empty
  // list, so it travels as its own flag.
  const installedAppsError = $derived(!!(data as { installedAppsError?: boolean }).installedAppsError);
  const writableMemoryIds = $derived((agent.memoryItems ?? []).filter((m) => m.role === 'read-write').map((m) => m.memory.id));
  // #713: agents bundled with this one — co-installed siblings plus AgentImport
  // edges, assembled server-side (see the loader for why siblings are the source
  // of truth for a Team Agent's personas).
  // #1173: what the Bundled tab can add (see the loader). An agent with nothing
  // bundled yet still gets the tab when there is something to add to it.
  const bundleCandidates = $derived(
    (data as { bundleCandidates?: Array<{ id: string; name: string; urn: string }> }).bundleCandidates ?? [],
  );
  const bundleCandidatesError = $derived(
    (data as { bundleCandidatesError?: boolean }).bundleCandidatesError ?? false,
  );
  const nextImportPosition = $derived((data as { nextImportPosition?: number }).nextImportPosition ?? 1);
  const bundleResult = $derived(form as { bundleError?: string; bundleAdded?: boolean; grantOutcome?: import('$lib/grants/door-report').DoorGrantOutcome } | null);
  let bundling = $state(false);
  const bundledMayBeIncomplete = $derived((data as { bundledMayBeIncomplete?: boolean }).bundledMayBeIncomplete ?? false);
  const bundledAgents = $derived(
    (data as { bundledAgents?: BundledAgentRow[] }).bundledAgents ?? [],
  );

  // Agents with a system memory get the Chatbot Control tab. The chatbot
  // sub-tab system opens per-conversation or per-partial sub-tabs when the
  // user clicks a row, so they can drill down without leaving the page.
  const hasSystemMemory = $derived(!!agent.systemMemoryId);

  // #352 tab reorg: Profile (agent info) is the landing tab; Memories and
  // AI Providers were split out of the old Settings tab; the old "Memory"
  // node browser is now "Nodes"; Settings keeps the danger zone.
  type TabId = 'tasks' | 'processes' | 'profile' | 'boot' | 'memories' | 'apps' | 'tickers' | 'bundled' | 'nodes' | 'chatbot' | 'ai' | 'settings';
  let activeTab = $state<TabId>('profile');

  // ── Chatbot Control sub-tab state ────────────────────────────────────
  // The Chatbot Control tab has an "index" view (lists conversations +
  // partials) and zero or more per-item sub-tabs that the user has opened
  // by clicking a row.

  interface ChatbotSubTab {
    id: string;           // 'index' | `conv:${loc}` | `partial:${loc}`
    label: string;
    kind?: 'conversation' | 'partial';
    loc?: string;         // set for conversation and partial sub-tabs
  }

  let openSubTabs = $state<ChatbotSubTab[]>([{ id: 'index', label: 'Overview' }]);
  let activeSubTab = $state<string>('index');

  function openConversationTab(loc: string, label: string) {
    const tabId = `conv:${loc}`;
    if (!openSubTabs.find((t) => t.id === tabId)) {
      openSubTabs = [...openSubTabs, { id: tabId, label, kind: 'conversation', loc }];
    }
    activeSubTab = tabId;
    void nodeBodies.load(loc);
  }

  function openPartialTab(loc: string, label: string) {
    const tabId = `partial:${loc}`;
    if (!openSubTabs.find((t) => t.id === tabId)) {
      openSubTabs = [...openSubTabs, { id: tabId, label, kind: 'partial', loc }];
    }
    activeSubTab = tabId;
    void nodeBodies.load(loc);
  }

  function closeSubTab(id: string) {
    if (id === 'index') return; // overview is always present
    openSubTabs = openSubTabs.filter((t) => t.id !== id);
    if (activeSubTab === id) activeSubTab = 'index';
  }

  // ── Chatbot data derivations ─────────────────────────────────────────
  // All nodes in the agent's system memory, sliced into conversations,
  // their stages, and the partials under prompts:partials.

  // portal#3064: nothing is read until the tab that shows it opens. One feed per agent, owned here so the answer
  // outlives the tab; a different agent (same route, new param) gets a fresh one.
  // Keyed on primitives: the agent's id and the memories each read covers. A reload of the same agent (any form action
  // invalidates the page) hands over new objects and must not discard what was read; adding or removing a memory, or
  // changing the system memory, changes what a read covers and does.
  const nodesScopeKey = $derived(JSON.stringify([agent.id, agent.systemMemoryId ?? null, (agent.memoryItems ?? []).map((m) => m.memory.id).sort()]));
  const systemScopeKey = $derived(JSON.stringify([agent.id, agent.systemMemoryId ?? null]));
  const nodesFeed = $derived.by(() => { void nodesScopeKey; return new AgentNodesFeed(untrack(() => agent.id), 'nodes'); });
  const systemFeed = $derived.by(() => { void systemScopeKey; return new AgentNodesFeed(untrack(() => agent.id), 'system'); });
  $effect(() => {
    const f = systemFeed;
    if (activeTab === 'chatbot' && hasSystemMemory) untrack(() => { void f.load(); });
  });
  // #3064: the open sub-tabs name nodes of ONE system memory. When the agent or its system memory changes (SvelteKit
  // reuses this page across agents) they name nodes that are not there, and the new scope's bodies were never asked for:
  // go back to the Overview. A reload of the same agent keeps the key, so it keeps its tabs.
  let subTabScope = untrack(() => systemScopeKey);
  $effect(() => {
    const key = systemScopeKey;
    if (key === subTabScope) return;
    subTabScope = key;
    openSubTabs = [{ id: 'index', label: 'Overview' }];
    activeSubTab = 'index';
  });

  // #3064 slice 2: the list carries no body; `data` / `content` of an opened conversation or partial come from here.
  // portal#3074: each Retry stays mounted and focused while it reads (one policy, `RetryFocus`).
  const systemRetry = new RetryFocus();
  const bodyRetry = new RetryFocus();
  // A new agent or system scope replaces what the Retry buttons read: a read still in flight for the old one stops counting.
  $effect(() => {
    void systemScopeKey;
    untrack(() => { systemRetry.invalidate(); bodyRetry.invalidate(); });
  });
  let chatbotRoot = $state<HTMLElement>();
  const nodeBodies = $derived.by(() => { void systemScopeKey; return new SystemNodeBodies(untrack(() => agent.id)); });
  const systemNodes = $derived<MemoryNode[]>(
    systemFeed.nodes.filter((n) => n.memoryId === agent.systemMemoryId),
  );

  // Memory URN for the system memory (used to render full node URNs)
  const systemMemoryUrn = $derived(
    (agent.memoryItems ?? []).find((m) => m.memory.id === agent.systemMemoryId)?.memory.urn ?? '',
  );

  function nodeToRow(n: MemoryNode): NodeRow {
    return {
      id: n.id,
      loc: n.loc,
      name: n.name,
      description: n.description,
      nodeType: n.nodeType,
      // Loader can return system-memory nodes even when the agent's
      // memoryItems doesn't include the system memory, leaving
      // systemMemoryUrn empty. Render bare loc as fallback rather than
      // crash the page; data-shape fix belongs at the loader.
      // R-2 (2026-05-06): also guard empty n.loc for the same reason.
      urn: systemMemoryUrn && n.loc ? composeNodeUrn(systemMemoryUrn, n.loc) : n.loc,
    };
  }

  // Conversations: nodes directly under "conversations:" (depth 2)
  const conversationRows = $derived<NodeRow[]>(
    systemNodes
      .filter((n) => n.loc.startsWith('conversations:') && n.loc.split(':').length === 2)
      .sort((a, b) => a.loc.localeCompare(b.loc))
      .map(nodeToRow),
  );

  // Tabs (#352): Profile · Memories · Nodes · [Chatbot Control] · AI Providers
  // · Settings. Chatbot Control is shown only when the agent has a system
  // memory; it sits next to Nodes because it drills into the system memory's
  // conversation nodes. The live chatbot is exercised from an App (App
  // detail → Chat tab), not the agent builder; agent-level testing lives on
  // the /test tester.
  const tabs = $derived<{ id: TabId; label: string }[]>([
    { id: 'profile', label: 'Profile' },
    { id: 'boot', label: t('agent.boot.tab', 'Boot prompt') },
    { id: 'tasks', label: t('agent.tasks.tab', 'Tasks') },
    { id: 'processes', label: t('agent.processes.tab', 'Processes') },
    { id: 'memories', label: 'Memories' },
    { id: 'apps', label: 'Apps' },
    { id: 'tickers', label: t('agent.tickers.tab', 'Ticker templates') },
    // #713: only for an agent that actually bundles others (a Team Agent and
    // its personas) — an always-empty tab on every ordinary agent is noise,
    // same reasoning as Chatbot Control below.
    ...(bundledAgents.length > 0 || bundledMayBeIncomplete || bundleCandidates.length > 0 || bundleCandidatesError ? [{ id: 'bundled' as TabId, label: 'Bundled agents' }] : []),
    { id: 'nodes', label: 'Nodes' },
    ...(hasSystemMemory ? [{ id: 'chatbot' as TabId, label: 'Chatbot Control' }] : []),
    { id: 'ai', label: 'AI Providers' },
    { id: 'settings', label: 'Settings' },
  ]);

  // Partials: nodes under "prompts:partials:" (depth 3), exclude the parent
  // "prompts:partials" itself.
  const partialRows = $derived<NodeRow[]>(
    systemNodes
      .filter((n) => n.loc.startsWith('prompts:partials:') && n.loc.split(':').length === 3)
      .sort((a, b) => a.loc.localeCompare(b.loc))
      .map(nodeToRow),
  );

  // Stages belonging to a given conversation loc (e.g. "conversations:setup")
  function stageRowsFor(conversationLoc: string): NodeRow[] {
    return systemNodes
      .filter((n) => n.loc.startsWith(conversationLoc + ':') && n.loc.split(':').length === 3)
      .sort((a, b) => a.loc.localeCompare(b.loc))
      .map(nodeToRow);
  }

  // Used by the partial sub-tab to show the partial's content
  function nodeAtLoc(loc: string): MemoryNode | undefined {
    return systemNodes.find((n) => n.loc === loc);
  }

  const initialAgentSettingsForm = untrack(() => submittedForm<AgentSettingsForm>(form, 'agentSettings') as AgentSettingsSuperform | null ?? data.form);
  const {
    form: agentSettingsForm,
    errors: agentSettingsErrors,
    constraints: agentSettingsConstraints,
    message: agentSettingsMessage,
    allErrors: agentSettingsAllErrors,
    submitting: agentSettingsSubmitting,
    enhance: agentSettingsEnhance,
  } = superForm<AgentSettingsForm, App.Superforms.Message, AgentSettingsForm>(initialAgentSettingsForm, {
    // portal#2751: the POST may have gone through, so say it is unconfirmed.
    onError: postFailureOnError((): MessageSink => agentSettingsMessage, postFailureText({ kind: 'change', what: t('form.agent-settings.unconfirmed', 'the agent settings were saved') })),
    validators: zod4Client(agentSettingsSchema),
    validationMethod: 'oninput',
    scrollToError: 'smooth',
    autoFocusOnError: 'detect',
    clearOnSubmit: 'none',
  });
  const initialRegisterDefaultsForm = untrack(() => submittedForm<AgentRegisterDefaultsForm>(form, 'registerDefaults') as AgentRegisterDefaultsSuperform | null ?? data.registerDefaultsForm);
  const {
    form: registerDefaultsForm,
    message: registerDefaultsMessage,
    submitting: registerDefaultsSubmitting,
    enhance: registerDefaultsEnhance,
    isTainted: registerDefaultsIsTainted,
    reset: registerDefaultsReset,
  } = superForm<AgentRegisterDefaultsForm, App.Superforms.Message, AgentRegisterDefaultsForm>(initialRegisterDefaultsForm, {
    // portal#2751: the POST may have gone through, so say it is unconfirmed.
    onError: postFailureOnError((): MessageSink => registerDefaultsMessage, postFailureText({ kind: 'change', what: t('form.agent-register-default.unconfirmed', 'the register default was saved') })),
    validators: zod4Client(agentRegisterDefaultsSchema),
    validationMethod: 'oninput',
    clearOnSubmit: 'none',
    // The default (true) restores the PAGE-LOAD value after a successful save,
    // so the box showed the opposite of what was just saved (#971 QA). Keep the
    // returned form, which carries the saved value and is untainted on success.
    resetForm: false,
  });
  // #942: this component is reused across /app/agents/[id] navigations.
  // - Another AGENT: reset to its value, dropping A's edits and A's banner, so
  //   A's value can never post to B.
  // - The SAME agent re-read (another form on the page saved): reseed only a
  //   clean form, so an unsaved change here survives (#971 Codex P2). A save of
  //   THIS form arrives untainted with the saved value, so it keeps its "Saved".
  // - The FIRST run is skipped: the store was just seeded, either from the
  //   loader or from a full-page (no-JS) submission's action form, and the
  //   latter must keep the value the user tried to save beside its error
  //   (#971 Codex P2).
  let registerDefaultsAgentId = untrack(() => data.agent.id);
  let registerDefaultsSeeded = false;
  $effect(() => {
    const seeded = data.registerDefaults?.mentionOnly ?? false;
    const agentId = data.agent.id;
    untrack(() => {
      if (!registerDefaultsSeeded) {
        registerDefaultsSeeded = true;
      } else if (agentId !== registerDefaultsAgentId) {
        registerDefaultsAgentId = agentId;
        registerDefaultsReset({ data: { mentionOnly: seeded }, newState: { mentionOnly: seeded } });
      } else if (!registerDefaultsIsTainted()) {
        registerDefaultsForm.update((current) => ({ ...current, mentionOnly: seeded }), { taint: false });
      }
    });
  });
  // "Saved" describes the value that was saved. Once the box is edited again it
  // would sit beside an unsaved value, so an edit clears it (#971 Codex P2).
  // An error stays: it still describes the last attempt.
  function clearSavedBanner() {
    if ($registerDefaultsMessage?.type === 'success') registerDefaultsMessage.set(undefined);
  }
  const registerDefaultsError = $derived($registerDefaultsMessage?.type === 'error' ? $registerDefaultsMessage.text : null);
  const registerDefaultsSuccess = $derived($registerDefaultsMessage?.type === 'success' ? $registerDefaultsMessage.text : null);

  // #1275: the context-reset switch, written like the register default above
  // and for the same reasons (#942/#971): the saved value is kept after a save,
  // a reused component re-seeds on another agent, a clean form follows the
  // server and an edited one does not, and a refused no-JS submit keeps the
  // attempted value beside its error.
  const resetContextSaved = $derived(data.resetContext.kind === 'ok' ? data.resetContext.value : false);
  // The form id is agent-specific: Superforms routes a page-store action result
  // by form id, so a late result for agent A must not match the form once it
  // shows agent B (same scope check as the boot prompt above).
  const initialResetContextForm = untrack(() => {
    const result = submittedForm<AgentResetContextForm>(form, 'resetContext') as AgentResetContextSuperform | null;
    return result && result.id === data.resetContextForm.id ? result : data.resetContextForm;
  });
  const {
    form: resetContextForm,
    message: resetContextMessage,
    submitting: resetContextSubmitting,
    enhance: resetContextEnhance,
    isTainted: resetContextIsTainted,
    reset: resetContextReset,
  } = superForm<AgentResetContextForm, App.Superforms.Message, AgentResetContextForm>(initialResetContextForm, {
    // portal#2751: the POST may have gone through, so say it is unconfirmed.
    onError: postFailureOnError((): MessageSink => resetContextMessage, postFailureText({ kind: 'change', what: t('form.agent-reset-context.unconfirmed', 'the context reset setting was saved') })),
    validators: zod4Client(agentResetContextSchema),
    validationMethod: 'oninput',
    clearOnSubmit: 'none',
    resetForm: false,
  });
  let resetContextAgentId = untrack(() => data.agent.id);
  let resetContextSeeded = false;
  $effect(() => {
    const seeded = resetContextSaved;
    const agentId = data.agent.id;
    const formId = data.resetContextForm.id;
    untrack(() => {
      if (!resetContextSeeded) {
        resetContextSeeded = true;
      } else if (agentId !== resetContextAgentId) {
        resetContextAgentId = agentId;
        resetContextReset({ id: formId, data: { resetContextAfterTask: seeded }, newState: { resetContextAfterTask: seeded } });
      } else if (!resetContextIsTainted()) {
        resetContextForm.update((current) => ({ ...current, resetContextAfterTask: seeded }), { taint: false });
      }
    });
  });
  function clearResetContextSaved() {
    if ($resetContextMessage?.type === 'success') resetContextMessage.set(undefined);
  }
  const resetContextError = $derived($resetContextMessage?.type === 'error' ? $resetContextMessage.text : null);
  const resetContextSuccess = $derived($resetContextMessage?.type === 'success' ? $resetContextMessage.text : null);
  // Save is offered only for a change, so an unchanged value sends nothing.
  const resetContextChanged = $derived($resetContextForm.resetContextAfterTask !== resetContextSaved);

  // portal#2068: only THIS Agent's own result may seed its roles editor. A late
  // result for the Agent just left carries that Agent's form id; the page-wide
  // action data would otherwise hand it to the editor that remounts for the next.
  const memberRolesSeed = $derived.by(() => {
    const submitted = submittedForm<AgentMemberRolesForm>(form, 'updateMemberRoles') as AgentMemberRolesSuperform | null;
    return memberRolesSeedFor(submitted, data.memberRolesForm);
  });

  const initialAddMemoryForm = untrack(() => submittedForm<AddAgentMemoryForm>(form, 'addMemory') as AddAgentMemorySuperform | null ?? data.addMemoryForm);
  const {
    form: addMemoryForm,
    errors: addMemoryErrors,
    message: addMemoryMessage,
    submitting: addMemorySubmitting,
    enhance: addMemoryEnhance,
  } = superForm<AddAgentMemoryForm, App.Superforms.Message, AddAgentMemoryForm>(initialAddMemoryForm, {
    // portal#2751: the POST may have gone through, so say it is unconfirmed.
    onError: postFailureOnError((): MessageSink => addMemoryMessage, postFailureText({ kind: 'change', what: t('form.agent-memory-add.unconfirmed', 'the memory was added') })),
    validators: zod4Client(addAgentMemorySchema),
    validationMethod: 'oninput',
    scrollToError: 'smooth',
    autoFocusOnError: 'detect',
    clearOnSubmit: 'none',
    onUpdated: ({ form }) => {
      if (form.valid && form.message?.type !== 'error') {
        addMemoryForm.update((current) => ({ ...current, memoryId: '' }), { taint: false });
      }
    },
  });

  const initialUpdateMemoryRoleForm = untrack(() => submittedForm<UpdateAgentMemoryRoleForm>(form, 'updateMemoryRole') as UpdateAgentMemoryRoleSuperform | null ?? data.updateMemoryRoleForm);
  const {
    form: updateMemoryRoleForm,
    errors: updateMemoryRoleErrors,
    message: updateMemoryRoleMessage,
    submitting: updateMemoryRoleSubmitting,
    enhance: updateMemoryRoleEnhance,
  } = superForm<UpdateAgentMemoryRoleForm, App.Superforms.Message, UpdateAgentMemoryRoleForm>(initialUpdateMemoryRoleForm, {
    // portal#2751: the POST may have gone through, so say it is unconfirmed.
    onError: postFailureOnError((): MessageSink => updateMemoryRoleMessage, postFailureText({ kind: 'change', what: t('form.agent-memory-role.unconfirmed', "the memory's access was changed") })),
    validators: zod4Client(updateAgentMemoryRoleSchema),
    validationMethod: 'oninput',
    scrollToError: 'smooth',
    autoFocusOnError: 'detect',
    clearOnSubmit: 'none',
  });

  const initialRemoveMemoryForm = untrack(() => submittedForm<RemoveAgentMemoryForm>(form, 'removeMemory') as RemoveAgentMemorySuperform | null ?? data.removeMemoryForm);
  const {
    form: removeMemoryForm,
    errors: removeMemoryErrors,
    message: removeMemoryMessage,
    submitting: removeMemorySubmitting,
    enhance: removeMemoryEnhance,
  } = superForm<RemoveAgentMemoryForm, App.Superforms.Message, RemoveAgentMemoryForm>(initialRemoveMemoryForm, {
    // portal#2751: the POST may have gone through, so say it is unconfirmed.
    onError: postFailureOnError((): MessageSink => removeMemoryMessage, postFailureText({ kind: 'change', what: t('form.agent-memory-remove.unconfirmed', 'the memory was removed') })),
    validators: zod4Client(removeAgentMemorySchema),
    validationMethod: 'oninput',
    scrollToError: 'smooth',
    autoFocusOnError: 'detect',
    clearOnSubmit: 'none',
  });
  const initialDeleteForm = untrack(() => submittedForm<DeleteAgentForm>(form, 'deleteAgent') as DeleteAgentSuperform | null ?? data.deleteForm);
  const {
    form: deleteForm,
    errors: deleteErrors,
    message: deleteMessage,
    submitting: deleteSubmitting,
    enhance: deleteEnhance,
  } = superForm<DeleteAgentForm, App.Superforms.Message, DeleteAgentForm>(initialDeleteForm, {
    // portal#2751: the POST may have gone through, so say it is unconfirmed.
    onError: postFailureOnError((): MessageSink => deleteMessage, postFailureText({ kind: 'change', what: t('form.agent-delete.unconfirmed', 'the agent was deleted') })),
    validators: zod4Client(deleteAgentSchema),
    validationMethod: 'oninput',
    scrollToError: 'smooth',
    autoFocusOnError: 'detect',
    clearOnSubmit: 'none',
  });

  let isEditing = $state(untrack(() => {
    const submitted = submittedForm<AgentSettingsForm>(form, 'agentSettings') as AgentSettingsSuperform | null;
    return !!submitted && submitted.message?.type !== 'success';
  }));
  let confirmDelete = $state(untrack(() => !!submittedForm<DeleteAgentForm>(form, 'deleteAgent')));

  const inputClass = "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 placeholder-zinc-400 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-white dark:placeholder-zinc-500";

  function urnSlug(urn: string): string {
    // The agent slug is the LAST ':'-segment. `Agent.urn` is server-canonicalized
    // (e.g. `hrn:agent:<org>::<slug>`), so dropping only the FIRST segment left
    // `agent:<org>::<slug>` in the edit box — which updateAgent would then
    // slugify back INTO the stored slug, corrupting the URN on save (same class
    // as the app-detail slugOfUrn bug). Take the final segment only.
    const idx = urn.lastIndexOf(':');
    return idx >= 0 ? urn.slice(idx + 1) : urn;
  }

  function openEdit() {
    agentSettingsForm.update((current) => ({
      ...current,
      name: agent.name ?? '',
      urnSlug: urnSlug(agent.urn),
      description: agent.description ?? '',

      visibility: agent.visibility ?? 'ORGANIZATION',
      systemMemoryId: '',
      personaRole: agent.personaRole ?? '',
    }), { taint: false });
    isEditing = true;
  }

  const agentSettingsActionError = $derived(
    $agentSettingsMessage?.type === 'error'
      ? $agentSettingsMessage.text
      : ($agentSettingsAllErrors[0]?.messages[0] ?? null),
  );
  const agentNameError = $derived($agentSettingsErrors.name?.[0] ?? null);
  const agentUrnError = $derived($agentSettingsErrors.urnSlug?.[0] ?? null);
  const addMemoryError = $derived($addMemoryErrors.memoryId?.[0] ?? null);
  const addMemoryActionError = $derived($addMemoryMessage?.type === 'error' ? $addMemoryMessage.text : $addMemoryErrors._kind?.[0] ?? null);
  const addMemoryActionSuccess = $derived($addMemoryMessage?.type === 'success' ? $addMemoryMessage.text : null);
  const updateMemoryRoleActionError = $derived(
    $updateMemoryRoleMessage?.type === 'error'
      ? $updateMemoryRoleMessage.text
      : $updateMemoryRoleErrors.memoryId?.[0] ?? $updateMemoryRoleErrors.role?.[0] ?? $updateMemoryRoleErrors._kind?.[0] ?? null,
  );
  const updateMemoryRoleActionSuccess = $derived($updateMemoryRoleMessage?.type === 'success' ? $updateMemoryRoleMessage.text : null);
  const removeMemoryActionError = $derived(
    $removeMemoryMessage?.type === 'error'
      ? $removeMemoryMessage.text
      : $removeMemoryErrors.memoryId?.[0] ?? $removeMemoryErrors._kind?.[0] ?? null,
  );
  const removeMemoryActionSuccess = $derived($removeMemoryMessage?.type === 'success' ? $removeMemoryMessage.text : null);
  const deleteActionError = $derived(
    $deleteMessage?.type === 'error'
      ? $deleteMessage.text
      : $deleteErrors._kind?.[0] ?? null,
  );

  $effect(() => {
    if ($agentSettingsMessage?.type === 'success') isEditing = false;
  });
  $effect(() => {
    const submitted = submittedForm<AddAgentMemoryForm>(form, 'addMemory') as AddAgentMemorySuperform | null;
    if (submitted && (!submitted.valid || submitted.message?.type === 'error')) {
      activeTab = 'memories';
    }
  });
  $effect(() => {
    const submittedUpdate = submittedForm<UpdateAgentMemoryRoleForm>(form, 'updateMemoryRole');
    const submittedRemove = submittedForm<RemoveAgentMemoryForm>(form, 'removeMemory');
    if (submittedUpdate || submittedRemove) activeTab = 'memories';
  });
  $effect(() => {
    if (submittedForm<DeleteAgentForm>(form, 'deleteAgent')) {
      activeTab = 'settings';
      confirmDelete = true;
    }
  });
  // #942: a full-page (no-JS) save of the register default comes back as a
  // fresh page on Profile; open Settings so its result and the attempted value
  // are visible, as the delete form above does (#971 Codex P2).
  $effect(() => {
    if (submittedForm<AgentRegisterDefaultsForm>(form, 'registerDefaults') || submittedForm<AgentResetContextForm>(form, 'resetContext') || submittedForm<{ _kind: 'setAgentBase' }>(form, 'setAgentBase') || submittedForm<{ _kind: 'setAgentIndexRefs' }>(form, 'setAgentIndexRefs')) activeTab = 'settings';
  });
  // portal#1142 S8: a no-JS pointer result opens Settings too, where it shows.
  $effect(() => {
    if ((form as { pointer?: PointerResult } | null)?.pointer) activeTab = 'settings';
  });

  // A delayed action from another route instance must not seed these forms
  // or reopen the tab. Superforms also uses this route-specific id to isolate stores.
  const bootStartSubmission = $derived.by(() => {
    const result = submittedForm(form, 'bootStart') as typeof data.bootStartForm | null;
    return result?.id === data.bootStartForm?.id ? result : null;
  });
  const bootCompileSubmission = $derived.by(() => {
    const result = submittedForm(form, 'bootCompile') as typeof data.bootCompileForm | null;
    return result?.id === data.bootCompileForm?.id ? result : null;
  });
  const bootApproveSubmission = $derived.by(() => {
    const result = submittedForm(form, 'bootApprove') as typeof data.bootApproveForm | null;
    return result?.id === data.bootApproveForm?.id ? result : null;
  });
  $effect(() => {
    if (bootStartSubmission || bootCompileSubmission || bootApproveSubmission) activeTab = 'boot';
  });

  // portal#3152: a refused Approve is held here, above the boot tab, so the reload that follows it (and a
  // tab that leaves source mode) cannot take it away. It belongs to one visit of one Agent's Boot prompt tab:
  // leaving either drops it, and an answer to a press made before that is dropped too.
  let bootRefusal = $state<string | null>(null);
  let bootVisit = 0;
  function leaveBootVisit() { bootVisit++; bootRefusal = null; }
  function startBootApprove() {
    bootRefusal = null;
    const visit = bootVisit;
    return (refusal: string) => {
      if (visit !== bootVisit) return false;
      bootRefusal = refusal;
      return true;
    };
  }
  const bootAgentId = $derived(data.agent.id);
  $effect.pre(() => {
    void bootAgentId;
    untrack(leaveBootVisit);
  });
  $effect.pre(() => {
    if (activeTab !== 'boot') untrack(leaveBootVisit);
  });
  // Once a read shows the current compiled revision approved, the refusal is history.
  $effect(() => {
    const source = data.bootSource;
    const compiled = source?.mode === 'source' || source?.mode === 'compiled-only' ? source.compiled : null;
    if (bootRefusal !== null && compiled && compiled.approvedRevision === compiled.revision) bootRefusal = null;
  });

  function submitMemoryRoleChange(e: Event) {
    const select = e.currentTarget as HTMLSelectElement;
    const memoryId = select.dataset.memoryId ?? '';
    updateMemoryRoleForm.update(
      (current) => ({ ...current, memoryId, role: select.value as UpdateAgentMemoryRoleForm['role'] }),
      { taint: false },
    );
    select.form?.requestSubmit();
  }

  function setRemoveMemory(memoryId: string) {
    removeMemoryForm.update((current) => ({ ...current, memoryId }), { taint: false });
  }

  // #1020: Remove lives in the memory row's ⋯ menu; one hidden form below the
  // table is submitted for the picked memory. No confirm, as before.
  let removeMemoryFormEl = $state<HTMLFormElement | null>(null);
  async function removeMemory(memoryId: string) {
    if ($removeMemorySubmitting) return;
    setRemoveMemory(memoryId);
    await tick();
    removeMemoryFormEl?.requestSubmit();
  }

  // Label for the agent's own visibility (PERSONAL/ORGANIZATION/PUBLIC).
  // The old "mixed visibility" warnings (agent vs more-restrictive memory) were
  // removed with #610: the Agent-PUBLIC congruence invariant (hrn:node:hadronmemory.com:specs:cor:acl:080:03) is
  // now enforced server-side, so an incongruent PUBLIC state can't be reached,
  // and the warnings were confusing for the non-PUBLIC cases.
  const visibilityLabel: Record<string, string> = { PERSONAL: 'Personal', ORGANIZATION: 'Organization', PUBLIC: 'Public' };

  // portal#1850 (hrn:node:hadronmemory.com:specs:cor:dmo:050:19): plain words for each offer-readiness reason
  // code, one line per reason in the server's (clone refusal's) order. The
  // fallback prints the raw code so a new server code is VISIBLE, never
  // swallowed. Subjects render as names only — the contract exposes no id or
  // URN to link (see AgentOfferSubject in $lib/types). "organization" is the
  // portal's established spelling (the Visibility row says Organization); the
  // count pluralises the subject-carrying reasons (UX #1859: a sentence about
  // three memories should not say "a memory").
  const offerReasonText = (reason: { code: string; count: number }): string => {
    const one = reason.count === 1;
    switch (reason.code) {
      case 'AGENT_NOT_PUBLIC': return t('agent.offer.reason.not-public', 'Not public — another organization can only subscribe to, install or clone a PUBLIC Agent');
      case 'AGENT_RETIRED': return t('agent.offer.reason.retired', 'This Agent is retired');
      case 'CLONE_LINKED_MEMORY_ENCRYPTED': return one
        ? t('agent.offer.reason.memory-encrypted.one', 'A linked memory is encrypted')
        : t('agent.offer.reason.memory-encrypted.many', '{count} linked memories are encrypted', { count: reason.count });
      case 'CLONE_LINKED_MEMORY_UNREADABLE': return one
        ? t('agent.offer.reason.memory-unreadable.one', 'A linked memory is not readable by another organization')
        : t('agent.offer.reason.memory-unreadable.many', '{count} linked memories are not readable by another organization', { count: reason.count });
      case 'CLONE_BASE_UNUSABLE': return one
        ? t('agent.offer.reason.base-unusable.one', 'The base Agent can’t be used by another organization')
        : t('agent.offer.reason.base-unusable.many', '{count} base Agents can’t be used by another organization', { count: reason.count });
      case 'CLONE_IMPORT_UNUSABLE': return one
        ? t('agent.offer.reason.import-unusable.one', 'An imported Agent can’t be used by another organization')
        : t('agent.offer.reason.import-unusable.many', '{count} imported Agents can’t be used by another organization', { count: reason.count });
      default: return t('agent.offer.reason.unknown', 'Blocked: {code}', { code: reason.code });
    }
  };
  // The names and counts after a reason sentence, " · "-separated: names the
  // server chose to show, then the cap overflow, then the subjects even the
  // manager may not read (counts only — the hidden line carries its own noun,
  // never a dangling "N you can't view"; UX #1859).
  const offerReasonDetail = (reason: { subjects: Array<{ name: string }>; omittedByCap: number; hiddenByAccess: number }): string => {
    const parts: string[] = [];
    if (reason.subjects.length > 0) parts.push(reason.subjects.map((s) => s.name).join(', '));
    if (reason.omittedByCap > 0) parts.push(t('agent.offer.more', '+{count} more', { count: reason.omittedByCap }));
    if (reason.hiddenByAccess > 0) parts.push(reason.hiddenByAccess === 1
      ? t('agent.offer.hidden.one', '1 more item you can’t view')
      : t('agent.offer.hidden.many', '{count} more items you can’t view', { count: reason.hiddenByAccess }));
    return parts.join(' · ');
  };
  const offerNotPublic = $derived((agent.offerReadiness?.reasons ?? []).some((r) => r.code === 'AGENT_NOT_PUBLIC'));

  let selectMemoryOpen = $state(false);

  const memoryIdsInAgent = $derived(new Set((agent.memoryItems ?? []).map((item) => item.memory.id)));
  // portal#3063: the "Add memory" pool is read when the Memories tab opens, not
  // with every visit to the page. portal#3066: it is the Agent's own
  // organization's memories and subscriptions, for every caller. An org-less Agent
  // has none: its pool is the caller's own memories, which the loader sends.
  type PoolMemory = { id: string; urn: string; name: string; visibility?: string | null; class?: string };
  type PoolOrg = { name: string; memories: PoolMemory[]; subscriptions: Array<{ memory: PoolMemory }> };
  let poolOrgs = $state<PoolOrg[]>([]);
  let poolState = $state<'idle' | 'loading' | 'ready' | 'failed'>('idle');
  // Which Agent the pool state belongs to: SvelteKit reuses this component for the next Agent
  // (Agent to Agent navigation), and a read for the first must never answer for the second.
  let poolAgentId = $state<string | null>(null);
  let poolRequest: AbortController | null = null;
  async function loadMemoryPool() {
    poolRequest?.abort();
    const request = (poolRequest = new AbortController());
    const forAgent = untrack(() => agent.id);
    poolAgentId = forAgent;
    poolState = 'loading';
    try {
      const res = await fetch(`/app/agents/${encodeURIComponent(forAgent)}/memory-pool`, { signal: request.signal });
      if (!res.ok) throw new Error(`memory-pool ${res.status}`);
      const body = (await res.json()) as { orgs: PoolOrg[] };
      if (request.signal.aborted) return;
      poolOrgs = body.orgs;
      poolState = 'ready';
    } catch {
      // A superseded or abandoned request is not a failure.
      if (!request.signal.aborted) poolState = 'failed';
    }
  }
  $effect(() => {
    const tab = activeTab;
    const id = agent.id;
    if (tab !== 'memories' || !agent.organizationId) return;
    untrack(() => {
      // A pool read for another Agent is not this Agent's: start over.
      if (poolAgentId !== id) {
        poolOrgs = [];
        poolState = 'idle';
      }
      if (poolState === 'idle') void loadMemoryPool();
    });
    return () => {
      // Leaving the tab, or the Agent, drops an unfinished read; coming back asks again.
      untrack(() => {
        if (poolState === 'loading') {
          poolRequest?.abort();
          poolState = 'idle';
        }
      });
    };
  });
  const poolCurrent = $derived(poolAgentId === agent.id);
  const poolPending = $derived(!!agent.organizationId && (!poolCurrent || poolState === 'idle' || poolState === 'loading'));
  const poolFailed = $derived(poolCurrent && poolState === 'failed');

  const allMemories = $derived.by(() => {
    const seen = new Set<string>();
    const result: Array<{ id: string; urn: string; name: string; visibility?: string | null; class?: string; orgName?: string }> = [];
    for (const o of poolCurrent && agent.organizationId ? poolOrgs : []) {
      for (const m of o.memories) {
        if (!seen.has(m.id)) {
          seen.add(m.id);
          result.push({ ...m, orgName: o.name });
        }
      }
      for (const s of o.subscriptions) {
        if (!seen.has(s.memory.id)) {
          seen.add(s.memory.id);
          // A subscribed memory is another organization's, which the pool does not name.
          result.push({ ...s.memory, orgName: '' });
        }
      }
    }
    // Include system memories fetched separately (they're excluded from
    // org.memories but needed for the "Add memory" and system-memory
    // selector dropdowns).
    for (const m of orgSystemMemories) {
      if (!seen.has(m.id)) {
        seen.add(m.id);
        result.push({ ...m, orgName: org?.name ?? '' });
      }
    }
    // #642: for a user-owned (org-less) agent, the caller's OWN personal memories
    // are the "Add memory" source (the loader sends none for an org agent).
    for (const m of ((data as any).personalMemories ?? []) as Array<{ id: string; urn: string; name: string; visibility?: string | null; class?: string }>) {
      if (!seen.has(m.id)) {
        seen.add(m.id);
        result.push({ ...m, orgName: '' });
      }
    }
    return result;
  });
  const availableMemories = $derived(allMemories.filter((m) => !memoryIdsInAgent.has(m.id) && m.class !== 'system'));
  // The agent's own system memory is NOT part of memoryItems; surface it on the
  // Memories tab as a fixed, read-only entry (can't be reassigned or removed).
  const systemMemory = $derived(
    agent.systemMemoryId ? allMemories.find((m) => m.id === agent.systemMemoryId) ?? null : null,
  );
  // The memory chosen in the "Add memory" picker — used to label the picker button.
  const selectedAddMemory = $derived(allMemories.find((m) => m.id === $addMemoryForm.memoryId));

  const profileActions = $derived.by(() => {
    const actions: NodeMenuAction[] = [];
    // Keep the existing org-only install route/audience.
    if (org) actions.push({ id: 'install', label: t('agent.actions.install', 'Install into app'), href: `/app/orgs/${encodeURIComponent(org.id)}/agents/install/${encodeURIComponent(agent.id)}` });
    // #1262: clone into an organization the caller administers. The eligible-org
    // list is a hint; the server's ADMIN gate on the target is authoritative.
    if (showCloneEntry({ visibility: agent.visibility, canManage: !!data.canManageAgent, eligibleCount: eligibleCloneTargets(navOrgs, data.currentUserId).length })) {
      actions.push({ id: 'clone', label: t('agent.actions.clone', 'Clone to organization'), href: `/app/agents/${encodeURIComponent(agent.id)}/clone` });
    }
    if (agent.systemMemoryId) actions.push({ id: 'conversations', label: t('agent.actions.conversations', 'Conversation editor'), href: `/app/agents/${encodeURIComponent(agent.id)}/conversations` });
    if (data.systemMemoryIdentity?.urn) actions.push({ id: 'system-memory', label: t('agent.actions.system-memory', 'Open system memory'), href: `/app/memories/${encodeURIComponent(data.systemMemoryIdentity.id)}` });
    return actions;
  });

  // ── Memories tab grid (#371 follow-up) ────────────────────────────────
  // The attached-memories list migrated from a hand-rolled card list to the
  // shared TanStack DataTable. Rows carry only what the cells render; the
  // role dropdown (?/updateMemoryRole) and Remove form (?/removeMemory) stay
  // inline in their cells, same pattern as the org memories grid.
  interface AgentMemoryRow {
    memoryId: string;
    name: string;
    urn: string;
    role: string;
  }

  const memoryRows = $derived<AgentMemoryRow[]>(
    (agent.memoryItems ?? []).map((item) => ({
      memoryId: item.memory.id,
      name: item.memory.name,
      urn: item.memory.urn,
      role: item.role,
    })),
  );

  // Role chip palette — preserves the green (read-write) / amber (read) chip
  // from the old card list.
  function roleChipClass(role: string): string {
    return role === 'read-write'
      ? '[border-color:rgb(134,239,172)] [background-color:rgb(240,253,244)] [color:rgb(21,128,61)] dark:[border-color:rgb(22,101,52)] dark:[background-color:rgb(20,83,45)] dark:[color:rgb(134,239,172)]'
      : '[border-color:rgb(252,211,77)] [background-color:rgb(255,251,235)] [color:rgb(180,83,9)] dark:[border-color:rgb(120,53,15)] dark:[background-color:rgb(69,26,3)] dark:[color:rgb(252,211,77)]';
  }

  let memoryFilter = $state('');

  const memoryColumns: PortalColumnDef<AgentMemoryRow>[] = [
    { accessorKey: 'name', header: 'Name', enableHiding: false, size: 240 }, // identity column
    { accessorKey: 'urn', header: 'URN', size: 340 },
    { accessorKey: 'role', id: 'access', header: 'Access', size: 150 },
    // Removing the only Remove affordance via the column menu is a trap.
    { id: 'actions', header: 'Actions', enableSorting: false, enableHiding: false, size: 80 },
  ];

  // ── Bundled agents grid (#713) ────────────────────────────────────────
  let bundledFilter = $state('');

  const bundledColumns: PortalColumnDef<BundledAgentRow>[] = [
    { accessorKey: 'name', header: 'Name', enableHiding: false, size: 200 }, // identity column
    { accessorKey: 'urn', header: 'URN', size: 300 },
    { accessorKey: 'personaRole', id: 'role', header: 'Role', size: 160 },
    { accessorKey: 'via', header: 'Bundled via', size: 180 },
    { accessorKey: 'description', header: 'Description', size: 260 },
  ];

  const bundledTable = createSvelteTable<BundledAgentRow>({
    get data() {
      return bundledAgents;
    },
    columns: bundledColumns,
    enableMultiSort: false,
    enableColumnResizing: true,
    columnResizeMode: 'onChange',
    state: {
      get globalFilter() {
        return bundledFilter;
      },
    },
    onGlobalFilterChange: (u) => {
      bundledFilter = typeof u === 'function' ? u(bundledFilter) : u;
    },
    globalFilterFn: 'includesString',
    initialState: { pagination: { pageIndex: 0, pageSize: 20 } },
  });

  const memoryTable = createSvelteTable<AgentMemoryRow>({
    get data() {
      return memoryRows;
    },
    columns: memoryColumns,
    enableMultiSort: false,
    enableColumnResizing: true,
    columnResizeMode: 'onChange',
    state: {
      get globalFilter() {
        return memoryFilter;
      },
    },
    onGlobalFilterChange: (u) => {
      memoryFilter = typeof u === 'function' ? u(memoryFilter) : u;
    },
    globalFilterFn: 'includesString',
    initialState: { pagination: { pageIndex: 0, pageSize: 20 } },
  });

  // ── Apps tab grid (#472) ──────────────────────────────────────────────
  // The installed-Apps list on the shared TanStack DataTable. Rows come from
  // the loader's member-scoped `installedApps`; org names come from the
  // layout's already-authorized member orgs (`navOrgs`), never a new fetch.
  // The table pages the rows already loaded; the loader is not server-paged.
  interface AgentAppRow {
    id: string;
    name: string;
    urn: string;
    orgId: string | null;
    /** Null for a personal (org-less) App, or an org this user is not a member of. */
    orgName: string | null;
  }

  const navOrgs = $derived((data as { navOrgs?: OrgSummary[] }).navOrgs ?? []);
  const appRows = $derived.by<AgentAppRow[]>(() => {
    const names = new Map(navOrgs.map((o) => [o.id, o.name]));
    return installedApps.map((a) => ({
      id: a.id,
      name: a.name,
      urn: a.urn,
      orgId: a.orgId || null,
      orgName: a.orgId ? (names.get(a.orgId) ?? null) : null,
    }));
  });
  // Only orgs that own at least one of this agent's Apps can narrow the list.
  const appOrgOptions = $derived(navOrgs.filter((o) => appRows.some((a) => a.orgId === o.id)));
  let appOrgPick = $state<string | null>(null);
  // A pick whose org left the data (reload, another agent) is no filter at all.
  const appOrgFilter = $derived(appOrgPick && appOrgOptions.some((o) => o.id === appOrgPick) ? appOrgPick : null);
  const appOrgFilterName = $derived(appOrgOptions.find((o) => o.id === appOrgFilter)?.name ?? null);
  const visibleAppRows = $derived(appOrgFilter ? appRows.filter((a) => a.orgId === appOrgFilter) : appRows);
  let appsFilter = $state('');
  let appOrgPickerOpen = $state(false);

  function appOrgLabel(a: AgentAppRow): string {
    if (a.orgName) return a.orgName;
    return a.orgId
      ? t('agent.apps.org-unavailable', 'Organization not visible to you')
      : t('agent.apps.org-personal', 'Personal');
  }

  const appColumns: PortalColumnDef<AgentAppRow>[] = [
    { accessorKey: 'name', header: 'Name', enableHiding: false, size: 240 }, // identity column
    { accessorKey: 'urn', header: 'URN', size: 340 },
    { accessorFn: (a) => appOrgLabel(a), id: 'org', header: 'Organization', size: 200 },
  ];

  const appsTable = createSvelteTable<AgentAppRow>({
    get data() {
      return visibleAppRows;
    },
    columns: appColumns,
    enableMultiSort: false,
    enableColumnResizing: true,
    columnResizeMode: 'onChange',
    state: {
      get globalFilter() {
        return appsFilter;
      },
    },
    onGlobalFilterChange: (u) => {
      appsFilter = typeof u === 'function' ? u(appsFilter) : u;
    },
    globalFilterFn: 'includesString',
    initialState: { pagination: { pageIndex: 0, pageSize: 20 } },
  });

  function pickAppOrg(o: OrgSummary | null) {
    appOrgPick = o?.id ?? null;
    appsTable.resetPageIndex();
  }

  // The page component is reused across /app/agents/[id] navigations; a filter
  // chosen on one agent must not carry to the next. Reads agent.id; the reset
  // itself is untracked (the table's reset reads and writes its own state).
  $effect(() => {
    void agent.id;
    untrack(() => {
      appOrgPick = null;
      appsFilter = '';
      appsTable.resetPageIndex();
    });
  });
</script>

<svelte:head><title>{agent.name} · Hadron</title></svelte:head>

<div class="space-y-4">
  <!-- Breadcrumb -->
  <Breadcrumb items={[
    { label: 'Dashboard', href: '/app/dashboard' },
    { label: 'Agents', href: agentsHref },
    { label: agent.name },
  ]} />

  <!-- Header -->
  <div class="flex items-start justify-between gap-4">
    <div class="min-w-0 flex-1">
      <h1 class="text-2xl font-bold text-zinc-900 dark:text-white"><span class="text-zinc-400 font-normal">Agent:</span> {agent.name}</h1>
      <Urn value={agent.urn} type="agent" />
      <!-- #1335: the server-emitted current URN of a readable source. Null or
           absent (a non-clone, or a source this viewer cannot read, which the
           server does not tell apart) renders nothing at all: no placeholder,
           no lookup. -->
      {#if agent.clonedFromAgentRef}
        <p class="mt-2 flex flex-wrap items-center gap-2 text-sm text-zinc-500" data-testid="clone-origin">
          <span>{t('agent.cloned-from', 'Cloned from')}</span>
          <Urn value={agent.clonedFromAgentRef} type="agent" linked />
        </p>
      {/if}
      {#if agent.description}
        <p class="mt-1 text-sm text-zinc-500">{agent.description}</p>
      {/if}
      {#if org}
        <p class="mt-1 text-xs text-zinc-400">Organization: {org.name}</p>
      {/if}
    </div>
    {#if profileActions.length > 0}
      <NodeActionsMenu label={t('agent.actions.label', 'Agent actions')} actions={profileActions} />
    {/if}
  </div>
  <TabRow items={tabs} active={activeTab} label={t('agent.tabs-label', 'Agent sections')} onselect={(id) => activeTab = id as typeof activeTab} />
  <div class="space-y-4" role="tabpanel" id="panel-{activeTab}" aria-labelledby="tab-{activeTab}" tabindex="0">

  <!-- Action feedback lives at page level so it stays visible no matter which
       tab's form produced it (#352 split the agent / memory / delete forms
       across the Profile, Memories, and Settings tabs). -->
  {#if updateMemoryRoleActionError || removeMemoryActionError || deleteActionError}
    <div role="alert" class="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-200">
      {updateMemoryRoleActionError ?? removeMemoryActionError ?? deleteActionError}
    </div>
  {/if}
  <LiveRegion>
  {#if $agentSettingsMessage?.type === 'success' && !isEditing}
    <div class="rounded-lg border border-green-800 bg-green-950 px-4 py-3 text-sm text-green-300">{$agentSettingsMessage.text}</div>
  {:else if addMemoryActionSuccess}
    <div class="rounded-lg border border-green-800 bg-green-950 px-4 py-3 text-sm text-green-300">{addMemoryActionSuccess}</div>
  {:else if updateMemoryRoleActionSuccess || removeMemoryActionSuccess}
    <div class="rounded-lg border border-green-800 bg-green-950 px-4 py-3 text-sm text-green-300">
      {updateMemoryRoleActionSuccess ?? removeMemoryActionSuccess}
    </div>
  {/if}
  </LiveRegion>

  <!-- ═══════════════════════════════════════════════════════════════════ -->
  <!-- PROFILE TAB — info of this agent (#352)                             -->
  <!-- ═══════════════════════════════════════════════════════════════════ -->
  {#if activeTab === 'tasks' && data.inheritance}
    <AgentDefinitions agentId={agent.id} read={data.inheritance.tasks} />
  {/if}
  {#if activeTab === 'processes' && data.inheritance}
    <AgentDefinitions agentId={agent.id} read={data.inheritance.processes} processes />
  {/if}
  {#if data.bootSource}
    <div hidden={activeTab !== 'boot'}>
      <!-- portal#2376: the two "not available" notes of the boot tab share one persistent region
           (each is the only thing its branch shows), so a note that arrives after the page is
           open is announced. -->
      <LiveRegion data-testid="boot-unavailable-region">
        {#if data.bootSource.mode === 'source-missing' && !data.bootSource.canStart}
          <p class="text-sm text-zinc-600 dark:text-zinc-400">{t('agent.boot.source-missing', 'This Agent points at a compiled prompt but has no source to edit.')}</p>
        {:else if data.bootSource.mode === 'source-unreadable'}
          <p class="text-sm text-zinc-600 dark:text-zinc-400">{t('agent.boot.source-unreadable', 'You can’t see this Agent’s boot prompt.')}</p>
        {/if}
      </LiveRegion>
      {#key data.bootApproveForm.id}
        <BootApproveOwner initial={data.bootApproveForm} submitted={bootApproveSubmission} onTab={activeTab === 'boot'} onPress={startBootApprove}>
          {#snippet children(heldApprove)}
          {#if data.bootSource.mode === 'legacy'}
            <p class="mb-3 text-sm text-zinc-600 dark:text-zinc-400">{t('agent.boot.no-source', 'This Agent has no boot prompt source yet.')}</p>
            {#if data.bootSource.canStart}
              {#key data.bootStartForm.id}<StartBootSource seeded={false} canManage={data.canManageAgent} initial={data.bootStartForm} submitted={bootStartSubmission} />{/key}
            {/if}
          {:else if data.bootSource.mode === 'source'}
            <!-- portal#3152: keyed on the Agent's forms and the source node, not its revision: a reload after a refused
                 Approve must not replace the region that announced it. The lint keys on the revision itself. -->
            {#key `${data.bootCompileForm.id}:${data.bootSource.node.id}`}
              <BootPromptSource refusal={bootRefusal} {heldApprove} showProvenance={activeTab === 'boot'} agentId={agent.id} shown={activeTab === 'boot'} canManage={data.canManageAgent} source={data.bootSource.node} compiled={data.bootSource.compiled} compileInitial={data.bootCompileForm} approveInitial={data.bootApproveForm} noPointer={data.bootSource.noPointer} compileSubmitted={bootCompileSubmission} approveSubmitted={bootApproveSubmission} />
            {/key}
          {:else if data.bootSource.mode === 'compiled-only'}
            <section data-boot-compiled-only>
              <p class="mb-2 text-sm text-zinc-600 dark:text-zinc-400">{t('agent.boot.compiled-only', 'You can’t see this Agent’s source, so this is the compiled prompt, read-only.')}</p>
              <p class="mb-3 text-xs"><Urn value={data.bootSource.compiled.urn} type="node" /> <span class="text-zinc-500 dark:text-zinc-400">{t('agent.boot.source-revision', 'revision {n}', { n: data.bootSource.compiled.revision })}</span></p>
              <!-- svelte-ignore a11y_no_noninteractive_tabindex: a scrollable text region must be reachable by keyboard (WCAG 2.1.1) -->
              <pre tabindex="0" aria-label={t('agent.boot.compiled-text-label', 'Compiled prompt text')} class="max-h-[32rem] overflow-auto whitespace-pre-wrap rounded-md border border-zinc-300 bg-zinc-50 p-3 font-mono text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100">{data.bootSource.compiled.content}</pre>
              {#if activeTab === 'boot'}{#key `${data.bootSource.compiled.id}:${data.bootSource.compiled.revision}`}<BootProvenance nodeId={data.bootSource.compiled.id} revision={data.bootSource.compiled.revision} />{/key}{/if}
            </section>
          {:else if data.bootSource.mode === 'source-missing'}
            {#if data.bootSource.canStart}
              {#key data.bootStartForm.id}<StartBootSource seeded={true} canManage={data.canManageAgent} initial={data.bootStartForm} submitted={bootStartSubmission} />{/key}
            {/if}
          {:else if data.bootSource.mode === 'source-unreadable'}
            <!-- the note is in the region above -->
          {:else}
            <p role="alert" class="text-sm text-red-600 dark:text-red-400">{t('agent.boot.unknown', 'The boot prompt could not be loaded. Reload the page to try again.')}</p>
          {/if}
          {/snippet}
        </BootApproveOwner>
      {/key}
      <!-- Outside source mode there is no step 4, so a held refusal is shown here. -->
      {#if activeTab === 'boot'}
        <div role="alert">{#if bootRefusal !== null && data.bootSource.mode !== 'source'}<p class="mt-3 text-sm text-red-600 dark:text-red-400">{bootRefusal}</p>{/if}</div>
      {/if}
    </div>
  {/if}
  {#if activeTab === 'profile'}
    <div class="space-y-8">

      <!-- Agent info (read-only). #352 follow-up: Profile is an info-only tab;
           the editable agent form lives on the Settings tab. -->
      <section class="max-w-lg">
        <h2 class="mb-4 font-semibold text-zinc-900 dark:text-white">Agent</h2>
        <div class="rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900 divide-y divide-zinc-200 dark:divide-zinc-800 overflow-hidden">
          <div class="flex items-center justify-between px-5 py-3">
            <span class="text-sm text-zinc-500">Visibility</span>
            <span class="text-sm font-medium text-zinc-900 dark:text-white">{visibilityLabel[agent.visibility]}</span>
          </div>
          {#if agent.description}
            <div class="px-5 py-3">
              <span class="text-sm text-zinc-500">Description</span>
              <p class="mt-1 text-sm text-zinc-900 dark:text-white">{agent.description}</p>
            </div>
          {/if}
          <!-- #974: persona DRESSING on a reusable role-actor. Not an identity —
               the named individual is a Worker cast into an App. -->
          {#if agent.personaRole}
            <div class="flex items-center justify-between px-5 py-3">
              <span class="text-sm text-zinc-500">{t('agent.persona.role', 'Persona role')}</span>
              <span class="text-sm font-medium text-zinc-900 dark:text-white">{agent.personaRole}</span>
            </div>
          {/if}
          {#if data.inheritance}
            <div class="min-w-0 space-y-1 px-5 py-3">
              <span class="text-sm text-zinc-500">{t('agent.base.heading', 'Base Agent')}</span>
              {#if data.inheritance.base.id}
                <div class="min-w-0">
                  <a class="break-words text-sm text-indigo-600 hover:underline dark:text-indigo-400" href="/app/agents/{encodeURIComponent(data.inheritance.base.id)}">{data.inheritance.base.agent?.name ?? data.inheritance.base.id}</a>
                  {#if data.inheritance.base.agent?.urn}<Urn value={data.inheritance.base.agent.urn} label={t('agent.base.label', 'base Agent')} linked />{/if}
                </div>
                {#if !data.inheritance.base.agent && !data.inheritance.base.error}<p class="text-sm text-zinc-500">{t('agent.base.unavailable', 'Base Agent details are unavailable.')}</p>{/if}
              {:else if !data.inheritance.base.error}
                <p class="text-sm text-zinc-500">{t('agent.base.none', 'No base Agent.')}</p>
              {/if}
              {#if data.inheritance.base.error}<p role="alert" class="break-words text-sm text-red-600">{data.inheritance.base.error}</p>{/if}
            </div>
          {/if}
          {#if data.systemMemoryIdentity?.urn}
            <div class="space-y-1 px-5 py-3">
              <span class="text-sm text-zinc-500">{t('agent.system-memory.label', 'Agent system memory')}</span>
              <div><Urn value={data.systemMemoryIdentity.urn} type="memory" linked label={t('agent.system-memory.label', 'Agent system memory')} /></div>
            </div>
          {/if}
          {#if org}
            <div class="flex items-center justify-between px-5 py-3">
              <span class="text-sm text-zinc-500">Organization</span>
              <span class="text-sm text-zinc-900 dark:text-white">{org.name}</span>
            </div>
          {/if}
          <div class="flex items-center justify-between px-5 py-3">
            <span class="text-sm text-zinc-500">Created</span>
            <span class="text-sm text-zinc-900 dark:text-white">{new Date(agent.createdAt).toLocaleDateString()}</span>
          </div>
        </div>
      </section>

      <!-- portal#1850 (hrn:node:hadronmemory.com:specs:cor:dmo:050:19): whether another organisation could
           subscribe to, install and clone this Agent. Manager-only by contract:
           offerReadiness is null for every other caller (PUBLIC readers
           included), and null renders NOTHING — no heading, no state line, no
           empty section. -->
      {#if agent.offerReadiness}
        <section class="max-w-lg">
          <h2 class="mb-3 font-semibold text-zinc-900 dark:text-white">{t('agent.offer.heading', 'Offering')}</h2>
          <div class="rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900 overflow-hidden">
            {#if agent.offerReadiness.ready}
              <div class="flex items-start gap-2 px-5 py-3">
                <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400"><path d="M20 6 9 17l-5-5"></path></svg>
                <div>
                  <p class="text-sm font-medium text-emerald-700 dark:text-emerald-400">{t('agent.offer.ready', 'Ready to be offered')}</p>
                  <p class="mt-0.5 text-sm text-zinc-500">{t('agent.offer.ready.detail', 'Another organization could subscribe to, install and clone this Agent as it stands.')}</p>
                </div>
              </div>
            {:else}
              <div class="px-5 py-3">
                <div class="flex items-start gap-2">
                  <!-- Amber state icon mirrors the ready check: the words carry the meaning, the shape matches it (UX #1859). -->
                  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="mt-0.5 shrink-0 text-amber-600 dark:text-amber-400"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>
                  <p class="text-sm font-medium text-amber-800 dark:text-amber-400">{t('agent.offer.not-ready', 'Not ready to be offered')}</p>
                </div>
                <ul class="mt-2 space-y-1">
                  <!-- Unkeyed: the server emits one reason per code, but a duplicate code key would be a Svelte runtime error, and nothing here reorders (BLIND #1859). -->
                  {#each agent.offerReadiness.reasons as reason}
                    {@const detail = offerReasonDetail(reason)}
                    <li class="text-sm text-zinc-900 dark:text-white">{offerReasonText(reason)}{#if detail}<span class="text-zinc-500">: {detail}</span>{:else}.{/if}</li>
                  {/each}
                </ul>
                {#if offerNotPublic}
                  <!-- "Make it PUBLIC" is the most common fix, and visibility
                       lives on the Settings tab — a link to existing settings,
                       not a make-ready action (out of scope per #1850). -->
                  <p class="mt-3 text-sm text-zinc-500">
                    {t('agent.offer.fix.visibility', 'Visibility can be changed in')} <button type="button" class="text-indigo-600 hover:underline dark:text-indigo-400" onclick={() => (activeTab = 'settings')}>{t('agent.offer.fix.settings', 'Settings')}</button>.
                  </p>
                {/if}
              </div>
            {/if}
          </div>
        </section>
      {/if}
      <AgentExtendedBy agentId={agent.id} requestedAfter={data.extendedAfter ?? null} result={data.extendedBy ?? { items: [], endCursor: null, hasMore: false, failed: true }} />

      <!-- Capabilities — removed per FR-013 (spec 006-asset-upload-redesign).
           The v1 per-agent asset-upload toggle is being replaced by a per-
           memory acceptsUploads gate on the memory settings page (US3,
           landing in a follow-up PR). -->

      <!-- Properties -->
      {#if agent.properties}
        <section class="max-w-lg">
          <h2 class="mb-3 font-semibold text-zinc-900 dark:text-white">Properties</h2>
          <pre class="rounded-lg border border-zinc-200 bg-zinc-50 p-4 text-xs text-zinc-700 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300 overflow-x-auto">{JSON.stringify(agent.properties, null, 2)}</pre>
        </section>
      {/if}

      <!-- Installation (008-agent-installation T068) -->
      {#if agent.memoryProvisioning || agent.installationPolicy || (agent.imports?.length ?? 0) > 0 || agent.appCount !== undefined}
        <section class="max-w-lg">
          <h2 class="mb-3 font-semibold text-zinc-900 dark:text-white">Installation</h2>
          <div class="rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900 divide-y divide-zinc-200 dark:divide-zinc-800 overflow-hidden">
            {#if agent.memoryProvisioning}
              <div class="flex items-center justify-between px-5 py-3">
                <span class="text-sm text-zinc-500">App memory</span>
                <span class="text-sm font-medium text-zinc-900 dark:text-white">{agent.memoryProvisioning.appMemory}</span>
              </div>
            {/if}
            {#if agent.installationPolicy}
              <div class="flex items-center justify-between px-5 py-3">
                <span class="text-sm text-zinc-500">Max members</span>
                <span class="text-sm font-medium text-zinc-900 dark:text-white">{agent.installationPolicy.maxMembers}</span>
              </div>
              <div class="px-5 py-3">
                <!-- #1405: re-keyed per Agent, so a draft typed for A never sits in B's editor. -->
                {#key agent.id}
                  <AgentMemberRolesEditor
                    canManage={!!data.canManageAgent}
                    roles={agent.installationPolicy.memberRoles}
                    initial={memberRolesSeed}
                  />
                {/key}
              </div>
            {/if}
            {#if agent.appCount !== undefined}
              <div class="flex items-center justify-between px-5 py-3">
                <span class="text-sm text-zinc-500">Installed in</span>
                <span class="text-sm font-medium text-zinc-900 dark:text-white">{agent.appCount} {agent.appCount === 1 ? 'App' : 'Apps'}</span>
              </div>
            {/if}
            {#if (agent.imports?.length ?? 0) > 0}
              <div class="px-5 py-3">
                <span class="text-sm text-zinc-500">Imports</span>
                <ul class="mt-2 space-y-1">
                  {#each agent.imports ?? [] as imp (imp.importedAgentId)}
                    <li class="text-sm text-zinc-900 dark:text-white">
                      <span class="text-zinc-400">{imp.position}.</span>
                      <!-- hadron-server#1526: importedAgent is null when the viewer may not
                           read that Agent. The import still exists, so the row stays,
                           unlinked, since its page would refuse them anyway. -->
                      {#if imp.importedAgent}
                        <a href="/app/agents/{imp.importedAgentId}" class="text-indigo-500 hover:underline dark:text-indigo-400">{imp.importedAgent.name}</a>
                      {:else}
                        <span class="text-zinc-500 italic">{t('agent.imports.unreadable', 'An agent you can’t view')}</span>
                      {/if}
                      {#if imp.required}
                        <span class="ml-2 rounded-md bg-amber-100 px-1.5 py-0.5 text-xs text-amber-800 dark:bg-amber-900 dark:text-amber-300">required</span>
                      {:else}
                        <span class="ml-2 rounded-md bg-zinc-100 px-1.5 py-0.5 text-xs text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">optional</span>
                      {/if}
                    </li>
                  {/each}
                </ul>
              </div>
            {/if}
          </div>
        </section>
      {/if}
    </div>
  {/if}

  <!-- ═══════════════════════════════════════════════════════════════════ -->
  <!-- MEMORIES TAB — memories attached to this agent (#352)               -->
  <!-- ═══════════════════════════════════════════════════════════════════ -->
  {#if activeTab === 'memories'}
    <section>
      <h2 class="mb-3 font-semibold text-zinc-900 dark:text-white">Memories
        <span class="ml-1 text-sm font-normal text-zinc-500">({(agent.memoryItems ?? []).length + (hasSystemMemory ? 1 : 0)})</span>
      </h2>

      {#if hasSystemMemory}
        <!-- The agent's own system memory — always attached, read-only, not
             reassignable/removable, so it renders as a fixed item rather than a
             table row. -->
        <div class="mb-3 flex items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900/50">
          <span title="System memory — always attached, read-only" class="shrink-0">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="text-zinc-400"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>
          </span>
          <a href="/app/memories/{agent.systemMemoryId}" class="min-w-0 truncate font-medium text-indigo-600 hover:underline dark:text-indigo-300">{systemMemory?.name ?? 'System memory'}</a>
          {#if systemMemory?.urn}<Urn value={systemMemory.urn} type="memory" size={10} />{/if}
          <span class="ml-auto shrink-0 rounded-full bg-zinc-200 px-2.5 py-0.5 text-xs font-medium text-zinc-600 dark:bg-zinc-700 dark:text-zinc-300">system · read-only</span>
        </div>
      {/if}

      {#if memoryRows.length > 0}
        <!-- 24rem offset tuned to this page's chrome (breadcrumb + header +
             tab bar above, Add-memory form below) — per-page convention. -->
        <div class="mb-4">
          <DataTable
            table={memoryTable}
            listKey="agent:memories"
            searchPlaceholder="Search memories..."
            searchAriaLabel="Search memories"
            bind:globalFilter={memoryFilter}
          >
            {#snippet cell(cell, m)}
              {#if cell.column.id === 'name'}
                <div class="flex min-w-0 items-center gap-1.5">
                  {#if m.role !== 'read-write'}
                    <span title="Read only" class="shrink-0"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="text-zinc-400"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg></span>
                  {/if}
                  <a href="/app/memories/{m.memoryId}" class="min-w-0 truncate font-medium text-indigo-600 hover:underline dark:text-indigo-300">{m.name}</a>
                </div>
              {:else if cell.column.id === 'urn'}
                <Urn value={m.urn} type="memory" size={10} />
              {:else if cell.column.id === 'access'}
                <form method="POST" action="?/updateMemoryRole" use:updateMemoryRoleEnhance class="flex items-center">
                  <input type="hidden" name="_kind" value="updateMemoryRole" />
                  <input type="hidden" name="memoryId" value={m.memoryId} />
                  <select name="role" value={m.role} data-memory-id={m.memoryId} onchange={submitMemoryRoleChange} disabled={$updateMemoryRoleSubmitting} class="rounded-full border px-2.5 py-0.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50 {roleChipClass(m.role)}">
                    <option value="read">read</option>
                    <option value="read-write">read-write</option>
                  </select>
                </form>
              {:else if cell.column.id === 'actions'}
                <NodeActionsMenu
                  actions={[{ id: 'remove', label: 'Remove', danger: true }]}
                  onselect={(id) => { if (id === 'remove') removeMemory(m.memoryId); }}
                  label={`Actions for ${m.name}`}
                  disabled={$removeMemorySubmitting}
                  fixed
                  compact
                />
              {/if}
            {/snippet}
          </DataTable>
          <form bind:this={removeMemoryFormEl} method="POST" action="?/removeMemory" use:removeMemoryEnhance class="hidden">
            <input type="hidden" name="_kind" value="removeMemory" />
            <input type="hidden" name="memoryId" value={$removeMemoryForm.memoryId} />
          </form>
        </div>
      {:else}
        <p class="mb-4 text-sm text-zinc-500">No memories in this agent.</p>
      {/if}

      <!-- portal#3063: the pool's read outcome. The regions are always mounted; only their content comes and goes. -->
      <LiveRegion data-testid="memory-pool-status">
        {#if poolPending}<p class="text-xs text-zinc-500">{t('agent.memories.pool-loading', 'Loading memories you can add…')}</p>{/if}
      </LiveRegion>
      {#if !poolPending && poolFailed}
        <div class="flex items-center gap-3">
          <p role="alert" class="text-xs text-red-600 dark:text-red-400">{t('agent.memories.pool-failed', 'Could not load the memories you can add.')}</p>
          <button type="button" onclick={() => void loadMemoryPool()} class="rounded-lg bg-zinc-200 px-3 py-1 text-xs font-medium text-zinc-900 hover:bg-zinc-300 dark:bg-zinc-700 dark:text-white dark:hover:bg-zinc-600">{t('agent.memories.pool-retry', 'Try again')}</button>
        </div>
      {:else if !poolPending && availableMemories.length > 0}
        <form method="POST" action="?/addMemory" use:addMemoryEnhance class="space-y-2" novalidate>
          <input type="hidden" name="_kind" value={$addMemoryForm._kind} />
          <div class="flex items-end gap-3">
          <div class="flex-1 max-w-md">
            <div id="agent-add-memory-label" class="mb-1 block text-xs text-zinc-500 dark:text-zinc-400">Add memory</div>
            <div class="flex gap-2">
              <button
                type="button"
                aria-describedby={addMemoryError ? 'agentAddMemoryError' : 'agent-add-memory-label'}
                onclick={() => selectMemoryOpen = true}
                aria-haspopup="dialog"
                aria-expanded={selectMemoryOpen}
                class="flex-1 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-left text-sm text-zinc-900 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white dark:hover:bg-zinc-800 {addMemoryError ? 'border-red-500' : ''}"
              >
                {#if $addMemoryForm.memoryId}
                  {selectedAddMemory?.name ?? 'Select a memory'}
                {:else}
                  Select a memory
                {/if}
              </button>
              <input type="hidden" name="memoryId" value={$addMemoryForm.memoryId} />
            </div>
            {#if addMemoryError}
              <p id="agentAddMemoryError" role="alert" class="mt-1 text-xs text-red-600 dark:text-red-400">{addMemoryError}</p>
            {/if}
            {#if addMemoryActionError}
              <p role="alert" class="mt-1 text-xs text-red-600 dark:text-red-400">{addMemoryActionError}</p>
            {/if}
          </div>
          <div>
            <label for="memRole" class="mb-1 block text-xs text-zinc-500 dark:text-zinc-400">Access</label>
            <select id="memRole" name="role" bind:value={$addMemoryForm.role} class="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white">
              <option value="read">Read</option>
              <option value="read-write">Read/Write</option>
            </select>
          </div>
          <button type="submit" disabled={!$addMemoryForm.memoryId || $addMemorySubmitting} class="rounded-lg bg-zinc-200 px-4 py-2 text-sm font-medium text-zinc-900 hover:bg-zinc-300 dark:bg-zinc-700 dark:text-white dark:hover:bg-zinc-600 disabled:cursor-not-allowed disabled:opacity-50">
            {$addMemorySubmitting ? 'Adding...' : 'Add'}
          </button>
          </div>
        </form>
      {:else if !poolPending && allMemories.length === 0}
        <p class="text-xs text-zinc-500">No memories available. Create a memory first.</p>
      {:else if !poolPending}
        <p class="text-xs text-zinc-500">All available memories are already in this agent.</p>
      {/if}
    </section>
  {/if}

  <!-- SelectMemory modal -->
  <SelectMemory
    memories={availableMemories}
    bind:open={selectMemoryOpen}
    onselect={(memory) => {
      addMemoryForm.update((current) => ({ ...current, memoryId: memory.id }));
    }}
  />

  <!-- ═══════════════════════════════════════════════════════════════════ -->
  <!-- TICKER TEMPLATES TAB — the tickers a worker cast from this Agent starts with (portal#1609) -->
  <!-- ═══════════════════════════════════════════════════════════════════ -->
  {#if activeTab === 'tickers'}
    <section>
      <h2 class="mb-3 font-semibold text-zinc-900 dark:text-white">{t('agent.tickers.heading', 'Ticker templates')}</h2>
      <AgentTickerTemplatesPanel agentId={data.agent.id} templates={data.tickerTemplates} impersonating={data.impersonating} />
    </section>
  {/if}

  <!-- ═══════════════════════════════════════════════════════════════════ -->
  <!-- APPS TAB — apps this agent is installed into (via the AppAgent join) -->
  <!-- ═══════════════════════════════════════════════════════════════════ -->
  {#if activeTab === 'apps'}
    <section>
      <div class="mb-3 flex items-center justify-between gap-3">
        <h2 class="font-semibold text-zinc-900 dark:text-white">Apps
          <span class="ml-1 text-sm font-normal text-zinc-500">({installedApps.length})</span>
        </h2>
        <!-- #648: a user-owned (org-less) agent installs as a PERSONAL app via
             the org-less create flow (org agents install from the org grid). -->
        {#if !agent.organizationId}
          <a
            href="/app/apps/new?agent={agent.id}"
            class="rounded-lg px-3 py-1.5 text-xs font-semibold text-white"
            style="background: #fb8500;"
          >Install as app</a>
        {/if}
      </div>
      {#if installedAppsError}
        <p role="alert" class="mb-3 text-sm text-red-600 dark:text-red-400">
          {installedApps.length > 0
            ? t('agent.apps.error-partial', 'Part of the Apps list could not be loaded, so this list may be incomplete. Reload to try again.')
            : t('agent.apps.error', 'The Apps list could not be loaded. Reload to try again.')}
        </p>
      {/if}
      {#if installedApps.length > 0}
        <div class="mb-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onclick={() => (appOrgPickerOpen = true)}
            aria-haspopup="dialog"
            aria-expanded={appOrgPickerOpen}
            class="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >{t('agent.apps.org-filter', 'Organization')}: {appOrgFilterName ?? t('agent.apps.org-all', 'All organizations')}</button>
          {#if appOrgFilter}
            <button
              type="button"
              onclick={() => pickAppOrg(null)}
              class="rounded-lg px-2 py-1.5 text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-300"
            >{t('agent.apps.org-clear', 'Clear')}</button>
          {/if}
        </div>
        <SelectOrg orgs={appOrgOptions} bind:open={appOrgPickerOpen} onselect={pickAppOrg} />
        <DataTable
          table={appsTable}
          listKey="agent:apps"
          searchPlaceholder="Search apps..."
          searchAriaLabel="Search apps"
          bind:globalFilter={appsFilter}
        >
          {#snippet cell(cell, a)}
            {#if cell.column.id === 'name'}
              <a href="/app/apps/{a.id}" class="inline-block max-w-full truncate align-bottom font-medium text-indigo-600 hover:underline dark:text-indigo-300" title={a.name}>{a.name}</a>
            {:else if cell.column.id === 'urn'}
              <Urn value={a.urn} type="app" size={10} />
            {:else if cell.column.id === 'org'}
              <span class="block truncate {a.orgName ? '' : 'text-zinc-500'}" title={a.orgName ? appOrgLabel(a) : undefined}>{appOrgLabel(a)}</span>
            {/if}
          {/snippet}
        </DataTable>
      {:else if !installedAppsError}
        <p class="text-sm text-zinc-500">This agent isn't installed into any apps yet.</p>
      {/if}
    </section>
  {/if}

  <!-- ═══════════════════════════════════════════════════════════════════ -->
  <!-- BUNDLED AGENTS TAB — agents this one carries with it (#713)          -->
  <!-- ═══════════════════════════════════════════════════════════════════ -->
  {#if activeTab === 'bundled'}
    <section>
      <h2 class="mb-3 font-semibold text-zinc-900 dark:text-white">Bundled agents
        <span class="ml-1 text-sm font-normal text-zinc-500">({bundledAgents.length})</span>
      </h2>
      <!-- #1173: bundle another agent (an AgentImport edge). The server decides
           who may and what is legal; its sentence is shown as is. -->
      {#if bundleCandidatesError}
        <p role="alert" class="mb-3 text-sm text-red-600 dark:text-red-400">
          {t('agent.bundled.add.unavailable', 'The list of agents you can bundle could not be loaded. Reload to try again.')}
        </p>
      {:else if bundleCandidates.length > 0}
        <form
          method="POST"
          action="?/addBundledAgent"
          class="mb-4 flex flex-wrap items-end gap-3"
          use:enhance={() => {
            bundling = true;
            return async ({ update }) => {
              await update();
              bundling = false;
            };
          }}
        >
          <input type="hidden" name="position" value={nextImportPosition} />
          <div class="min-w-[220px] flex-1">
            <label for="bundleAgentId" class="mb-1 block text-sm font-medium text-zinc-700 dark:text-zinc-300">{t('agent.bundled.add.label', 'Add a bundled agent')}</label>
            <select id="bundleAgentId" name="agentId" required class="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white">
              <option value="">{t('agent.bundled.add.placeholder', 'Select an agent…')}</option>
              {#each bundleCandidates as c (c.id)}
                <option value={c.id}>{c.name} — {c.urn}</option>
              {/each}
            </select>
          </div>
          <label class="flex items-center gap-2 pb-2 text-sm text-zinc-700 dark:text-zinc-300">
            <input type="checkbox" name="required" checked />
            {t('agent.bundled.add.required', 'Required')}
          </label>
          <button type="submit" disabled={bundling} class="rounded-lg bg-zinc-200 px-4 py-2 text-sm font-medium text-zinc-900 hover:bg-zinc-300 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-zinc-700 dark:text-white dark:hover:bg-zinc-600">
            {bundling ? t('agent.bundled.add.adding', 'Adding…') : t('agent.bundled.add.submit', 'Add')}
          </button>
        </form>
      {:else if org}
        <p class="mb-3 text-sm text-zinc-500">
          {t('agent.bundled.add.none', 'No agent is available to bundle. Only agents your organization has an active license for can be bundled.')}
        </p>
      {/if}
      {#if bundleResult?.bundleError}
        <p role="alert" class="mb-3 text-sm text-red-600 dark:text-red-400">{bundleResult.bundleError}</p>
      {/if}
      <LiveRegion>
        {#if !bundleResult?.bundleError && bundleResult?.bundleAdded}
          <p class="mb-3 text-sm text-green-700 dark:text-green-400">{t('agent.bundled.add.done', 'Agent bundled.')}</p>
        {/if}
      </LiveRegion>
      <DoorGrantReport outcome={bundleResult?.bundleAdded ? bundleResult.grantOutcome : null} />
      <LiveRegion>
        {#if bundledMayBeIncomplete}
          <p class="mb-3 text-xs text-zinc-500 dark:text-zinc-400">
            {t('agent.bundled.withheld', 'This list may be incomplete because some installed agents aren’t visible to you.')}
          </p>
        {/if}
      </LiveRegion>
      <!-- 24rem offset tuned to this page's chrome (breadcrumb + header + tab
           bar above) — per-page convention, same as the Memories grid. -->
      <DataTable
        table={bundledTable}
        listKey="agent:bundled-agents"
        searchPlaceholder="Search bundled agents..."
        searchAriaLabel="Search bundled agents"
        bind:globalFilter={bundledFilter}
      >
        {#snippet cell(cell, a)}
          {#if cell.column.id === 'name'}
            <a href="/app/agents/{a.id}" class="inline-block max-w-full truncate align-bottom font-medium text-indigo-600 hover:underline dark:text-indigo-300" title={a.name}>{a.name}</a>
          {:else if cell.column.id === 'urn'}
            <Urn value={a.urn} type="agent" size={10} />
          {:else if cell.column.id === 'role'}
            <span class="block min-w-0 truncate text-sm text-zinc-600 dark:text-zinc-400" title={a.personaRole ?? undefined}>{a.personaRole ?? '—'}</span>
          {:else if cell.column.id === 'via'}
            <span class="block min-w-0 truncate text-sm text-zinc-600 dark:text-zinc-400" title={a.via}>{a.via}</span>
          {:else if cell.column.id === 'description'}
            <!-- ?? undefined drops the attribute when there is no description (#2507, blind
                 review fold): title="" renders an empty tooltip on hover. -->
            <span class="block min-w-0 truncate text-sm text-zinc-600 dark:text-zinc-400" title={a.description ?? undefined}>{a.description ?? '—'}</span>
          {/if}
        {/snippet}
      </DataTable>
    </section>
  {/if}

  <!-- ═══════════════════════════════════════════════════════════════════ -->
  <!-- NODES TAB — browse the agent's memory nodes (was "Memory") (#352)   -->
  <!-- ═══════════════════════════════════════════════════════════════════ -->
  {#if activeTab === 'nodes'}
    <AgentNodesTab feed={nodesFeed} multiMemory={(agent.memoryItems ?? []).length > 1} {writableMemoryIds} scopeMemoryIds={(agent.memoryItems ?? []).map((item) => item.memory.id)} />
  {/if}

  <!-- ═══════════════════════════════════════════════════════════════════ -->
  <!-- CHATBOT CONTROL TAB                                               -->
  <!-- ═══════════════════════════════════════════════════════════════════ -->
  {#if activeTab === 'chatbot' && hasSystemMemory}
    <div class="space-y-4" bind:this={chatbotRoot}>
      <LiveRegion data-testid="agent-system-nodes-status">
        {#if systemFeed.status === 'loading'}
          <p class="text-sm text-zinc-500 dark:text-zinc-400">{t('agent.chatbot.loading', 'Loading conversations…')}</p>
        {/if}
      </LiveRegion>
      <p role="alert" class="empty:hidden rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200" data-testid="agent-system-nodes-error">{#if systemFeed.status === 'error'}{t('agent.chatbot.load-failed', 'Could not load this agent’s conversations.')}{/if}</p>
      {#if systemFeed.status === 'error' || systemRetry.pending}
        <button type="button" aria-disabled={systemRetry.ariaDisabled()} class="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-50 aria-disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-800"
          onclick={(e) => systemRetry.run(e.currentTarget, () => systemFeed.retry(), () => chatbotRoot?.querySelector<HTMLElement>('[data-testid="agent-chatbot-subtabs"] button'), () => chatbotRoot?.querySelector<HTMLElement>('[data-testid="agent-system-nodes-status"]'))}>{t('agent.chatbot.retry', 'Retry')}</button>
      {/if}
      <!-- Sub-tab bar -->
      <div class="flex flex-wrap items-center gap-1 border-b border-zinc-200 dark:border-zinc-800" data-testid="agent-chatbot-subtabs">
        {#each openSubTabs as subTab (subTab.id)}
          <div class="flex items-center">
            <button
              onclick={() => activeSubTab = subTab.id}
              class="border-b-2 px-3 py-1.5 text-sm font-medium transition
                {activeSubTab === subTab.id
                  ? 'border-indigo-500 text-indigo-600 dark:text-indigo-400'
                  : 'border-transparent text-zinc-500 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-200'}"
            >
              {subTab.label}
            </button>
            {#if subTab.id !== 'index'}
              <button onclick={() => closeSubTab(subTab.id)}
                class="ml-0.5 rounded px-1 text-xs text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                title="Close tab"
              >×</button>
            {/if}
          </div>
        {/each}
      </div>

      <!-- Sub-tab: Overview (conversations + partials) -->
      {#if activeSubTab === 'index'}
        <div class="space-y-6">
          <section>
            <div class="mb-3 flex items-center justify-between">
              <h2 class="font-semibold text-zinc-900 dark:text-white">Conversations</h2>
              <div class="flex items-center gap-4">
                <!-- #2100: management alone does not admit another user's personal Agent to the Tester. -->
                {#if data.canOpenTester === true}
                  <a href="/app/agents/{agent.id}/test"
                    class="text-sm text-indigo-600 hover:underline dark:text-indigo-400">
                    Open Tester →
                  </a>
                {/if}
                <a href="/app/agents/{agent.id}/conversations"
                  class="text-sm text-indigo-600 hover:underline dark:text-indigo-400">
                  Open conversation editor →
                </a>
              </div>
            </div>
            {#if systemFeed.status === 'ready'}
            <NodeTable
              nodes={conversationRows}
              searchPlaceholder="Search conversations..."
              emptyLabel="No conversations yet. Use the conversation editor to add one."
              onselect={(row) => openConversationTab(row.loc, row.name)}
            />
            {/if}
          </section>

          <section>
            <h2 class="mb-3 font-semibold text-zinc-900 dark:text-white">Partials</h2>
            {#if systemFeed.status === 'ready'}
            <NodeTable
              nodes={partialRows}
              searchPlaceholder="Search partials..."
              emptyLabel="No partials yet."
              onselect={(row) => openPartialTab(row.loc, row.name)}
            />
            {/if}
          </section>
        </div>
      {/if}

      <!-- Sub-tab: Conversation (stages list) -->
      {#each openSubTabs as subTab (subTab.id)}
        {#if subTab.id === activeSubTab && subTab.id.startsWith('conv:') && subTab.loc}
          {@const convLoc = subTab.loc}
          {@const conv = nodeAtLoc(convLoc)}
          <div class="space-y-4">
            <div>
              <h2 class="text-lg font-semibold text-zinc-900 dark:text-white">
                <span class="text-zinc-400 font-normal">Conversation:</span> {conv?.name ?? convLoc}
              </h2>
              {#if conv}
                <div class="mt-1"><Urn value={systemMemoryUrn && conv.loc ? composeNodeUrn(systemMemoryUrn, conv.loc) : conv.loc} type="node" /></div>
                {#if conv.description}
                  <p class="mt-1 text-sm text-zinc-500">{conv.description}</p>
                {/if}
                {@const convBody = nodeBodies.get(convLoc)}
                {@const convData = (convBody?.status === 'ready' && convBody.data && typeof convBody.data === 'object' ? convBody.data : {}) as Record<string, unknown>}
                {@const goals = Array.isArray(convData.goalDescriptions) ? convData.goalDescriptions : []}
                {@const signals = Array.isArray(convData.goalSignals) ? convData.goalSignals : []}
                <LiveRegion data-testid="agent-conversation-body-status">
                  {#if convBody?.status === 'loading'}
                    <p class="mt-2 text-xs text-zinc-500 dark:text-zinc-400">{t('agent.chatbot.conversation-loading', 'Loading goals…')}</p>
                  {/if}
                </LiveRegion>
                <p role="alert" class="empty:hidden mt-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200" data-testid="agent-conversation-body-error">{#if convBody?.status === 'error'}{t('agent.chatbot.conversation-failed', 'Could not load this conversation’s goals.')}{/if}</p>
                {#if convBody?.status === 'error' || bodyRetry.isPending(convLoc)}
                  <button type="button" aria-disabled={bodyRetry.ariaDisabled(convLoc)} class="mt-1 rounded-lg border border-zinc-300 px-2 py-1 text-xs hover:bg-zinc-50 aria-disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-800"
                    onclick={(e) => bodyRetry.run(e.currentTarget, () => nodeBodies.retry(convLoc), () => chatbotRoot?.querySelector<HTMLElement>('[data-testid="agent-conversation-goals"] li'), () => chatbotRoot?.querySelector<HTMLElement>('[data-testid="agent-conversation-body-status"]'), convLoc)}>{t('agent.chatbot.retry', 'Retry')}</button>
                {/if}
                {#if goals.length}
                  <div class="mt-2">
                    <span class="text-xs font-medium text-zinc-500">Goals:</span>
                    <ul class="mt-1 space-y-0.5" data-testid="agent-conversation-goals">
                      {#each goals as goal}
                        <li tabindex="-1" class="text-xs text-zinc-600 dark:text-zinc-400">- {goal}</li>
                      {/each}
                    </ul>
                  </div>
                {/if}
                {#if signals.length}
                  <div class="mt-1">
                    <span class="text-xs font-medium text-zinc-500">Signals:</span>
                    <span class="text-xs text-zinc-400">{signals.join(', ')}</span>
                  </div>
                {/if}
              {/if}
            </div>

            <section>
              <h3 class="mb-2 text-sm font-semibold text-zinc-900 dark:text-white">Stages</h3>
              <NodeTable
                nodes={stageRowsFor(convLoc)}
                searchPlaceholder="Search stages..."
                emptyLabel="No stages yet."
                onselect={(row) => {
                  // Stages open in the node detail page since they have their
                  // own rich editing (content, data, edges, etc.)
                  const memId = agent.systemMemoryId;
                  if (memId) {
                    window.location.href = `/app/memories/${memId}/nodes/${row.id}`;
                  }
                }}
              />
            </section>

            <p class="text-xs text-zinc-400">
              For inline prompt and extraction-spec editing, use the
              <a href="/app/agents/{agent.id}/conversations" class="text-indigo-500 hover:underline">full conversation editor</a>.
            </p>
          </div>
        {/if}
      {/each}

      <!-- Sub-tab: Partial -->
      {#each openSubTabs as subTab (subTab.id)}
        {#if subTab.id === activeSubTab && subTab.id.startsWith('partial:') && subTab.loc}
          {@const partialLoc = subTab.loc}
          {@const partial = nodeAtLoc(partialLoc)}
          {@const partialBody = nodeBodies.get(partialLoc)}
          <div class="space-y-4">
            <div>
              <h2 class="text-lg font-semibold text-zinc-900 dark:text-white">
                <span class="text-zinc-400 font-normal">Partial:</span> {partial?.name ?? partialLoc}
              </h2>
              {#if partial}
                <div class="mt-1"><Urn value={systemMemoryUrn && partial.loc ? composeNodeUrn(systemMemoryUrn, partial.loc) : partial.loc} type="node" /></div>
                {#if partial.description}
                  <p class="mt-1 text-sm text-zinc-500">{partial.description}</p>
                {/if}
              {/if}
            </div>

            <LiveRegion data-testid="agent-partial-body-status">
              {#if partialBody?.status === 'loading'}
                <p class="text-sm text-zinc-500 dark:text-zinc-400">{t('agent.chatbot.partial-loading', 'Loading content…')}</p>
              {/if}
            </LiveRegion>
            <p role="alert" class="empty:hidden rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200" data-testid="agent-partial-body-error">{#if partialBody?.status === 'error'}{t('agent.chatbot.partial-failed', 'Could not load this partial’s content.')}{/if}</p>
            {#if partialBody?.status === 'error' || bodyRetry.isPending(partialLoc)}
              <button type="button" aria-disabled={bodyRetry.ariaDisabled(partialLoc)} class="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-50 aria-disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-800"
                onclick={(e) => bodyRetry.run(e.currentTarget, () => nodeBodies.retry(partialLoc), () => chatbotRoot?.querySelector<HTMLElement>('[data-testid="agent-partial-content"]'), () => chatbotRoot?.querySelector<HTMLElement>('[data-testid="agent-partial-body-status"]'), partialLoc)}>{t('agent.chatbot.retry', 'Retry')}</button>
            {:else if partialBody?.status === 'ready'}
              {#if partialBody.content}
                <div tabindex="-1" data-testid="agent-partial-content" class="rounded-lg border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-950">
                  <pre class="whitespace-pre-wrap text-xs text-zinc-700 dark:text-zinc-300">{partialBody.content}</pre>
                </div>
              {:else}
                <p class="text-sm text-zinc-500 dark:text-zinc-400">No content.</p>
              {/if}
            {/if}

            {#if partial}
              <p class="text-xs text-zinc-400">
                <a href="/app/memories/{agent.systemMemoryId}/nodes/{partial.id}"
                  class="text-indigo-500 hover:underline">Edit this partial →</a>
              </p>
            {/if}
          </div>
        {/if}
      {/each}
    </div>
  {/if}

  <!-- ═══════════════════════════════════════════════════════════════════ -->
  <!-- AI PROVIDERS TAB — agent-owned AI service configs (#352)            -->
  <!-- ═══════════════════════════════════════════════════════════════════ -->
  <!-- Keep the Section mounted while hidden: switching tabs is not a readback,
       so pending writes, uncertainty lockout and refreshed rows must survive. -->
  <section class="max-w-2xl" hidden={activeTab !== 'ai'}>
      <AiServiceConfigSection
        ownerType="AGENT"
        ownerId={agent.id}
        ownerLabel={agent.name}
        ownerUrn={agent.urn}
        configs={data.agentConfigs ?? []}
        canManage={aiConfigCanManage({ ownerIsPerson: !agent.organizationId, orgMembers: org?.members, userId: data.currentUserId, canManageFlag: data.canManageAgent, impersonating: !!data.impersonating, platformAdmin: viewerIsPlatformAdmin })}
        ownerIsPerson={!agent.organizationId}
        currentUserId={data.currentUserId}
        configsError={data.configsError}
      />
    </section>

  <!-- ═══════════════════════════════════════════════════════════════════ -->
  <!-- SETTINGS TAB — the rest (#352)                                      -->
  <!-- ═══════════════════════════════════════════════════════════════════ -->
  {#if activeTab === 'settings'}
    {#if data.inheritanceManagement}
      <AgentInheritanceSettings management={data.inheritanceManagement} currentBase={data.inheritance.base} candidates={data.baseCandidates} baseForm={data.baseForm} indexRefsForm={data.indexRefsForm} actionData={form} />
    {/if}
    <div class="space-y-8">
      <!-- Agent settings (editable). #352 follow-up: the editable agent form
           lives here; the Profile tab shows the same info read-only. -->
      <section class="max-w-lg">
        <div class="mb-4 flex items-center justify-between">
          <h2 class="font-semibold text-zinc-900 dark:text-white">Agent</h2>
          {#if !isEditing}
            <button onclick={openEdit} class="rounded-md border border-zinc-300 px-3 py-1 text-xs text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800">Edit</button>
          {/if}
        </div>

        {#if isEditing}
          <form method="POST" action="?/update" use:agentSettingsEnhance
            class="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900 space-y-4" novalidate>
            <input type="hidden" name="_kind" value={$agentSettingsForm._kind} />
            {#if agentSettingsActionError}
              <div role="alert" class="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-200">{agentSettingsActionError}</div>
            {/if}
            <div>
              <label for="editName" class="mb-1 block text-sm font-medium text-zinc-700 dark:text-zinc-300">Name</label>
              <input id="editName" name="name" type="text" bind:value={$agentSettingsForm.name}
                aria-invalid={!!agentNameError}
                aria-describedby={agentNameError ? 'editNameError' : undefined}
                {...$agentSettingsConstraints.name}
                class="{inputClass} {agentNameError ? 'border-red-500 focus:border-red-500' : ''}" />
              {#if agentNameError}
                <p id="editNameError" role="alert" class="mt-1 text-xs text-red-600 dark:text-red-400">{agentNameError}</p>
              {/if}
            </div>
            <div>
              <label for="editUrn" class="mb-1 block text-sm font-medium text-zinc-700 dark:text-zinc-300">URN</label>
              <div class="flex items-stretch">
                <span class="inline-flex items-center rounded-l-lg border border-r-0 border-zinc-300 bg-zinc-100 px-3 text-sm text-zinc-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400">{urnPrefix}:</span>
                <input id="editUrn" name="urnSlug" type="text" bind:value={$agentSettingsForm.urnSlug}
                  aria-invalid={!!agentUrnError}
                  aria-describedby={agentUrnError ? 'editUrnError' : undefined}
                  {...$agentSettingsConstraints.urnSlug}
                  class="w-full rounded-r-lg border border-zinc-300 bg-white px-3 py-2 font-mono text-sm text-zinc-900 placeholder-zinc-400 focus:border-indigo-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-white dark:placeholder-zinc-500 {agentUrnError ? 'border-red-500 focus:border-red-500' : ''}" />
              </div>
              {#if agentUrnError}
                <p id="editUrnError" role="alert" class="mt-1 text-xs text-red-600 dark:text-red-400">{agentUrnError}</p>
              {/if}
            </div>
            <div>
              <label for="editDescription" class="mb-1 block text-sm font-medium text-zinc-700 dark:text-zinc-300">Description</label>
              <textarea id="editDescription" name="description" rows="3" placeholder="What this agent is for" bind:value={$agentSettingsForm.description} class={inputClass}></textarea>
            </div>
            <div>
              <label for="editVisibility" class="mb-1 block text-sm font-medium text-zinc-700 dark:text-zinc-300">Visibility</label>
              <select id="editVisibility" name="visibility" bind:value={$agentSettingsForm.visibility} class="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white">
                <option value="PERSONAL">Personal</option>
                <!-- ORGANIZATION visibility needs an org — hidden for a user-owned agent (#636). -->
                {#if org}
                  <option value="ORGANIZATION">Organization</option>
                {/if}
                <option value="PUBLIC">Public</option>
              </select>
            </div>
            {#if agent.systemMemoryId}
              <!-- #488: once attached, the server forbids changing/unsetting the
                   system memory, so there is no control here at all — #711 turned
                   the old disabled text input (which only ever showed the name)
                   into the memory itself: a hotlink to the memory page plus its
                   URN chip. No <label> without a control: the field heading is a
                   plain <div> so nothing dangles a `for=` at a missing input. -->
              <div>
                <div class="mb-1 block text-sm font-medium text-zinc-700 dark:text-zinc-300">Agent system memory</div>
                <div class="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-950">
                  <a href="/app/memories/{agent.systemMemoryId}" class="text-sm font-medium text-indigo-600 hover:underline dark:text-indigo-300">
                    {systemMemory?.name ?? 'System memory'}
                  </a>
                  {#if systemMemory?.urn}
                    <div class="mt-1"><Urn value={systemMemory.urn} type="memory" size={10} linked /></div>
                  {/if}
                </div>
                <p class="mt-1 text-xs text-zinc-400">The agent system memory is like an operating system. Unless you are the agent builder, don't edit it.</p>
              </div>
            {:else}
              <div>
                <label for="editSystemMemoryId" class="mb-1 block text-sm font-medium text-zinc-700 dark:text-zinc-300">Agent system memory <span class="text-zinc-500">(for conversations, automations, and more)</span></label>
                <select id="editSystemMemoryId" name="systemMemoryId" bind:value={$agentSettingsForm.systemMemoryId} class="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white">
                  <option value="">— None —</option>
                  {#each orgSystemMemories as sm}
                    <option value={sm.id}>{sm.name} ({sm.urn})</option>
                  {/each}
                </select>
                <p class="mt-1 text-xs text-zinc-400">Memory the agent uses for conversations, automations, and other tasks.</p>
              </div>
            {/if}
            <!-- The role belongs to the reusable Agent; the shared template
                 now lives in compiled boot prompt (#1241). -->
            <div>
              <label for="editPersonaRole" class="mb-1 block text-sm font-medium text-zinc-700 dark:text-zinc-300">{t('agent.persona.role', 'Persona role')}</label>
              <input id="editPersonaRole" name="personaRole" type="text" placeholder="backend-engineer" bind:value={$agentSettingsForm.personaRole}
                aria-describedby="editPersonaRoleHelp" class={inputClass} />
              <p id="editPersonaRoleHelp" class="mt-1 text-xs text-zinc-400">{t('agent.persona.role.help', 'Free-form role, by convention a slug like backend-engineer. Casting an agent into an App defaults the worker’s role to this.')}</p>
            </div>
            <div class="flex gap-3">
              <button type="submit" disabled={$agentSettingsSubmitting} class="rounded-lg bg-amber-500 px-4 py-2 text-sm font-medium text-white hover:bg-amber-600 disabled:opacity-50">{$agentSettingsSubmitting ? 'Saving...' : 'Save'}</button>
              <button type="button" onclick={() => isEditing = false} class="px-3 py-2 text-sm text-zinc-500 hover:text-zinc-300">Cancel</button>
            </div>
          </form>
        {:else}
          <div class="rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900 divide-y divide-zinc-200 dark:divide-zinc-800 overflow-hidden">
            <div class="flex items-center justify-between px-5 py-3">
              <span class="text-sm text-zinc-500">Visibility</span>
              <span class="text-sm font-medium text-zinc-900 dark:text-white">{visibilityLabel[agent.visibility]}</span>
            </div>
            {#if agent.description}
              <div class="px-5 py-3">
                <span class="text-sm text-zinc-500">Description</span>
                <p class="mt-1 text-sm text-zinc-900 dark:text-white">{agent.description}</p>
              </div>
            {/if}
            {#if agent.personaRole}
              <div class="flex items-center justify-between px-5 py-3">
                <span class="text-sm text-zinc-500">{t('agent.persona.role', 'Persona role')}</span>
                <span class="text-sm font-medium text-zinc-900 dark:text-white">{agent.personaRole}</span>
              </div>
            {/if}
            {#if agent.systemMemoryId}
              <div class="flex items-center justify-between px-5 py-3">
                <span class="text-sm text-zinc-500">Agent system memory</span>
                <a href="/app/memories/{agent.systemMemoryId}" class="text-sm font-medium text-indigo-500 hover:underline dark:text-indigo-400">{systemMemory?.name ?? 'System memory'} →</a>
              </div>
              <div class="flex items-center justify-between px-5 py-3">
                <span class="text-sm text-zinc-500">Conversations</span>
                <a href="/app/agents/{agent.id}/conversations" class="text-sm font-medium text-indigo-500 hover:underline dark:text-indigo-400">Conversation Editor →</a>
              </div>
            {/if}
            {#if org}
              <div class="flex items-center justify-between px-5 py-3">
                <span class="text-sm text-zinc-500">Organization</span>
                <span class="text-sm text-zinc-900 dark:text-white">{org.name}</span>
              </div>
            {/if}
            <div class="flex items-center justify-between px-5 py-3">
              <span class="text-sm text-zinc-500">Created</span>
              <span class="text-sm text-zinc-900 dark:text-white">{new Date(agent.createdAt).toLocaleDateString()}</span>
            </div>
          </div>
        {/if}
      </section>

      <!-- portal#1142 S8: the Agent's boot-prompt pointer (hadron-server#2219).
           Its own form and action, so it never rides along with the Agent form. -->
      <section class="max-w-lg" aria-labelledby="bootPointerHeading">
        <h2 id="bootPointerHeading" class="mb-3 font-semibold text-zinc-900 dark:text-white">{t('boot-pointer.agent.heading', 'Boot prompt pointer')}</h2>
        <!-- Re-keyed per Agent: the page component is reused across /agents/A → B,
             and a draft typed for A must never sit in B's form (George, #1246). -->
        {#key data.agent.id}
          <BootPromptPointer
            read={data.bootPointer}
            canManage={data.canManageAgent}
            action="?/setBootPrompt"
            result={pointerResultFor((form as { pointer?: PointerResult } | null)?.pointer, data.bootPointerKey)}
            idPrefix="agent-boot-pointer"
          />
        {/key}
      </section>

      <!-- #942: how this agent starts out in an App's default channel. Saved on
           its own (only registerDefaults is sent), so it never rides along
           with, or blocks, the Agent form above. -->
      <section class="max-w-lg" aria-labelledby="registerDefaultsHeading">
        <h2 id="registerDefaultsHeading" class="mb-2 font-semibold text-zinc-900 dark:text-white">{t('agent.register-defaults.heading', 'Channel attendance')}</h2>
        <p class="mb-3 text-sm text-zinc-500">{t('agent.register-defaults.help', 'When this agent is installed into an App, it’s added to the App’s default channel. This sets what counts as new for it there. It applies only to attendance created from now on. Existing attendance is edited on each App’s Channels page. Attendance never gives access to a channel’s memory.')}</p>
        {#if data.registerDefaults === null}
          <p role="alert" class="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300">{t('agent.register-defaults.load-failed', 'The current setting could not be loaded. Reload the page to try again.')}</p>
        {:else}
          <form method="POST" action="?/updateRegisterDefaults" use:registerDefaultsEnhance novalidate
            class="space-y-3 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
            <input type="hidden" name="_kind" value={$registerDefaultsForm._kind} />
            <label class="flex items-start gap-2 text-sm text-zinc-700 dark:text-zinc-300">
              <input type="checkbox" name="mentionOnly" bind:checked={$registerDefaultsForm.mentionOnly} onchange={clearSavedBanner} class="mt-0.5" aria-describedby="registerDefaultsMentionHelp" />
              <span>
                {t('app.channels.register.mentions.only', 'Only when mentioned')}
                <span id="registerDefaultsMentionHelp" class="block text-xs text-zinc-500">{$registerDefaultsForm.mentionOnly
                  ? t('agent.register-defaults.mention-only.on', 'New installs count only messages that mention this agent.')
                  : t('agent.register-defaults.mention-only.off', 'New installs count every message in the default channel.')}</span>
              </span>
            </label>
            {#if registerDefaultsError}
              <p role="alert" class="text-sm text-red-600 dark:text-red-400">{registerDefaultsError}</p>
            {/if}
            <LiveRegion>
              {#if !registerDefaultsError && registerDefaultsSuccess}
                <p class="text-sm text-emerald-600 dark:text-emerald-400">{registerDefaultsSuccess}</p>
              {/if}
            </LiveRegion>
            <button type="submit" disabled={$registerDefaultsSubmitting} class="rounded-lg bg-amber-500 px-4 py-2 text-sm font-medium text-white hover:bg-amber-600 disabled:opacity-50">
              {$registerDefaultsSubmitting ? t('agent.register-defaults.saving', 'Saving…') : t('agent.register-defaults.save', 'Save')}
            </button>
          </form>
        {/if}
      </section>

      <!-- #1275: whether a worker's host resets its context when its task ends.
           Saved on its own (only resetContextAfterTask is sent). Not rendered at
           all while the deployed server has no such field. The server decides who
           may change it; this page shows its refusal as text. The copy promises
           nothing about what a reset keeps, and says it is inert on a host that
           does not support it. -->
      {#if data.resetContext.kind !== 'absent'}
        <section class="max-w-lg" aria-labelledby="resetContextHeading">
          <h2 id="resetContextHeading" class="mb-2 font-semibold text-zinc-900 dark:text-white">{t('agent.reset-context.heading', 'Context reset')}</h2>
          <p class="mb-3 text-sm text-zinc-500">{t('agent.reset-context.help', 'When one of this agent’s workers finishes or cancels a task it started, and has no other started task, its host resets the worker’s context. The worker keeps its session. This takes effect only on hosts that support context reset; on any other host it does nothing. A reset clears what the worker was holding in mind, so keep anything important in its tasks or memories.')}</p>
          {#if data.resetContext.kind === 'failed'}
            <p role="alert" class="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300">{t('agent.reset-context.load-failed', 'The current setting could not be loaded. Reload the page to try again.')}</p>
          {:else}
            <form method="POST" action="?/updateResetContext" use:resetContextEnhance novalidate
              class="space-y-3 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
              <input type="hidden" name="_kind" value={$resetContextForm._kind} />
              <label class="flex items-start gap-2 text-sm text-zinc-700 dark:text-zinc-300">
                <input type="checkbox" name="resetContextAfterTask" bind:checked={$resetContextForm.resetContextAfterTask} onchange={clearResetContextSaved} class="mt-0.5" />
                <span>{t('agent.reset-context.label', 'Reset the worker’s context when its task ends')}</span>
              </label>
              {#if resetContextError}
                <p role="alert" class="text-sm text-red-600 dark:text-red-400">{resetContextError}</p>
              {/if}
              <LiveRegion>
                {#if !resetContextError && resetContextSuccess}
                  <p class="text-sm text-emerald-600 dark:text-emerald-400">{resetContextSuccess}</p>
                {/if}
              </LiveRegion>
              <button type="submit" disabled={$resetContextSubmitting || !resetContextChanged} class="rounded-lg bg-amber-500 px-4 py-2 text-sm font-medium text-white hover:bg-amber-600 disabled:opacity-50">
                {$resetContextSubmitting ? t('agent.reset-context.saving', 'Saving…') : t('agent.reset-context.save', 'Save')}
              </button>
            </form>
          {/if}
        </section>
      {/if}

      <!-- portal#2194: how long this agent's workers run. Managers only; the server
           still decides and its refusal is shown as text. -->
      {#if data.canManageAgent === true}
        <AgentLifecycle ownerId={agent.id} lifecycle={agent.lifecycle ?? 'LONG_LIVED'} />
        <!-- portal#2925: how many open tasks one of its workers may hold. Managers only; the server still decides. A missing
             value shows no control rather than a made-up number. -->
        {#if typeof agent.openTaskLimit === 'number'}
          <AgentOpenTaskLimit agentId={agent.id} limit={agent.openTaskLimit} />
        {/if}
      {/if}

      <!-- Danger zone -->
      <section class="max-w-lg">
        <h3 class="mb-2 text-sm font-semibold text-red-500">Danger zone</h3>
        {#if !confirmDelete}
          <button onclick={() => confirmDelete = true} class="rounded-md border border-red-300 px-3 py-1.5 text-sm text-red-500 hover:bg-red-50 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-950">
            Delete agent
          </button>
        {:else}
          <form method="POST" action="?/delete" use:deleteEnhance class="flex items-center gap-2" novalidate>
            <input type="hidden" name="_kind" value={$deleteForm._kind} />
            <span class="text-sm text-red-500">Delete "{agent.name}"? This cannot be undone.</span>
            <button type="submit" disabled={$deleteSubmitting} class="rounded-md bg-red-600 px-3 py-1.5 text-sm text-white hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-50">
              {$deleteSubmitting ? 'Deleting...' : 'Yes, delete'}
            </button>
            <button type="button" onclick={() => confirmDelete = false} class="text-sm text-zinc-500 hover:text-zinc-300">Cancel</button>
          </form>
        {/if}
      </section>
    </div>
  {/if}

  </div>
</div>
