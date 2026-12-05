/**
 * portal#2240 (ruling 0273): "When opening the page of an app in the portal, it
 * should not load more than it renders on the first screen it shows."
 *
 * Red-first acceptance: for every tab `resolveTabIntent` can return, plus the
 * default (no `?tab=`, which opens Chats), the server load issues exactly the
 * frame's operations and that tab's operations, nothing else. On main every
 * open ran every tab's reads (~20 operations) whatever was shown.
 *
 * The stubbed client dispatches on the operation name and REFUSES an operation
 * it has no row for, so a read added to the page later fails here by name
 * instead of slipping onto the first screen unnoticed (the same discipline as
 * roster-critical-path.test.ts, #2238).
 *
 * The expected sets below are the tab -> reads table the PR body carries. They
 * come from what each tab's markup reads (`+page.svelte`), not from what the
 * loader happened to fetch: a read belongs to a tab when that tab renders it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_TAB_IDS } from './tab-intent';
import { pickPayload, readGroupsFor } from './first-screen';

const h = vi.hoisted(() => {
  const ops: string[] = [];
  const docs: Record<string, string> = {};
  const opts = { orgApp: false, liveWorkerStop: false, membersFail: false, membersRefusal: null as string | null, agentsRefused: false, orgRefusal: null as string | null, attached: 'ok' as 'ok' | 'throws' | 'withheld' };
  const operationOf = (document: string) => /\b(?:query|mutation)\s+([A-Za-z]\w*)/.exec(document)?.[1] ?? '(anonymous)';
  const emptyPage = { items: [], total: 0, hasMore: false };
  const appRow = () => ({
    id: 'a1', urn: 'hrn:app:acme.com:team', name: 'Team', appType: 'WORKSTATION',
    role: 'OWNER', description: '', createUserPermission: 'DENY', identifyUserMethod: 'USER_ID',
    sessionTimeoutSeconds: 3600, anonymousTtlDays: 30,
    organizationId: opts.orgApp ? 'o1' : null,
    // An agent is linked, so the chat AI-config reads are in play: they are
    // the ones most likely to leak onto another tab's open.
    agentId: 'ag1', agents: [], members: [], surfaces: [], installedAgentUrn: null,
    availableMemberRoles: ['MEMBER'], agentTools: [],
  });
  const signals = () => (opts.liveWorkerStop
    ? [{ id: 's1', level: 'STOP', scope: 'WORKER', targetWorkerId: 'w1', targetHostId: null, setAt: '2026-11-18T00:00:00Z', until: null,
        setByUserId: 'u1', setByHostKey: null, live: true, endedAt: null, endKind: null, endedByUserId: null, endedByHostKey: null }]
    : []);
  const rows: Record<string, () => unknown> = {
    App: () => ({ app: appRow() }),
    AppOrgMembers: () => {
      if (opts.membersRefusal) throw Object.assign(new Error('refused'), { response: { data: { organization: null }, errors: [{ message: 'refused', extensions: { code: opts.membersRefusal } }] } });
      if (opts.membersFail) throw Object.assign(new Error('boom'), { response: { errors: [{ message: 'boom', extensions: { code: 'INTERNAL_SERVER_ERROR' } }] } });
      return { organization: { id: 'o1', members: [{ id: 'm1', role: 'ADMIN', user: { id: 'u1' } }] } };
    },
    AppDetailOrg: () => {
      if (opts.orgRefusal) throw Object.assign(new Error('refused'), { response: { data: { organization: null }, errors: [{ message: 'refused', extensions: { code: opts.orgRefusal } }] } });
      return { organization: { id: 'o1', name: 'Acme', urn: 'hrn:org:acme.com' } };
    },
    AiServiceConfigs: () => ({ aiServiceConfigs: emptyPage }),
    AppMembers: () => ({ app: { members: [] } }),
    MyAgents: () => ({ agents: emptyPage }),
    PublicAgents: () => ({ publicAgents: emptyPage }),
    MemberOrgIds: () => ({ organizations: { items: [], total: 0 } }),
    AppOrgAgents: () => {
      if (opts.agentsRefused) throw Object.assign(new Error('refused'), { response: { errors: [{ message: 'refused', extensions: { code: 'FORBIDDEN' } }] } });
      return { organization: { agents: [] } };
    },
    AppOrgAgentGrants: () => ({ organization: { agentOrgGrants: [] } }),
    ChatAiConfigChoices: () => ({ chatAiConfigChoices: [] }),
    ResolveAiServiceConfigs: () => ({ resolveAiServiceConfigs: [] }),
    AppChatbotAiConfig: () => ({ app: { chatbotAiConfigId: null } }),
    AppSaturationAlarmWakeRoles: () => ({ saturationAlarmWakeRoles: { appId: 'a1', roles: [] } }),
    AppNodesPage: () => ({ appNodesPage: emptyPage }),
    Workers: () => ({ workers: { items: [{ id: 'w1', name: 'Ada', urn: 'hrn:worker:acme.com:team:ada', retiredAt: null }], total: 1 } }),
    TeamChatMessages: () => ({ teamChatMessages: { items: [], total: 0 } }),
    TeamWorkItems: () => ({ teamWorkItems: { items: [], total: 0 } }),
    AppChatRootsPage: () => ({ appNodesPage: emptyPage }),
    SelfCanManage: () => ({ effectiveAccess: { canManage: true } }),
    AppChannels: () => ({ channels: { items: [], total: 0 } }),
    AppKeyScopes: () => ({ appKeysPage: emptyPage }),
    AppKeys: () => ({ appKeysPage: emptyPage }),
    AppViewerManages: () => ({ app: { id: 'a1', viewerManages: true } }),
    AppTeamRoster: () => ({ teamRoster: { workers: [] } }),
    AppBootPointers: () => ({ app: { appAgents: [] } }),
    AppInstallMarks: () => ({ app: { appAgents: [] } }),
    TeamStopSignals: () => ({ teamStopSignals: { signals: signals(), pageInfo: { hasNextPage: false, endCursor: null } } }),
    AppMemoryScope: () => ({ appMemoryScope: { items: [{ memoryId: 'm-scope', memoryUrn: 'hrn:mem:acme.com:scoped', name: 'Scoped', class: 'app', viewerCanWrite: true, sources: [{ kind: 'APP_MEMORY', agentId: null }] }], total: 1 } }),
    AppAttachedMemories: () => {
      if (opts.attached === 'throws') throw new Error('attached read failed');
      return { app: { attachedMemories: opts.attached === 'withheld' ? null : [] } };
    },
    AppUserMemoryClasses: () => ({ app: { viewerAppUserMemoryClasses: [] } }),
    AppMemories: () => ({ memories: { items: [], total: 0 } }),
    // Runs (already tab-gated before #2240; kept as it was).
    // portal#1949: the Activity tab's two views.
    AppActivity: () => ({ agentTeamEventsPage: { events: [], hasMore: false, nextCursor: null } }),
    AppUsageAccounts: () => ({ accountUsageAccounts: { asOf: '2026-12-05T00:00:00Z', complete: true, accounts: [] } }),
    AppRuns: () => ({ appRuns: { items: [], total: 0 } }),
    AppInstalledAgents: () => ({ app: { appAgents: [] } }),
    AppNodes: () => ({ appNodes: [] }),
    AppFlowsPage: () => ({ appNodesPage: emptyPage }),
    AgentTasksApp: () => ({ app: { id: 'a1', name: 'Team', urn: 'hrn:app:acme.com:team', organizationId: null } }),
    // Node-role templates (already tab-gated before #2240; kept as it was).
    RoleTemplates: () => ({ memoryConfigTemplates: { total: 0, items: [] } }),
    ConfigMemoryChoices: () => ({ memories: { items: [], total: 0 } }),
    // Secrets (a section of Settings, read when it is asked for): the list and the signing probe.
    AppSecrets: () => ({ secrets: { total: 0, items: [] } }),
    SecretChangeRequestState: () => ({ secretChangeRequest: null }),
    // Tickers (a section of Settings, read when it is asked for): the list, the ticker settings and the delivery settings.
    AppTickers: () => ({ tickers: [] }),
    AppTickerSettings: () => ({ appTickerSettings: { minCadenceSeconds: 120, selfSubscribeCadenceSeconds: 600, liveCap: 20, dailyWakeBudget: 500, dailyWakeBudgetDerived: true } }),
    AppDeliverySettings: () => ({ appDeliverySettings: { batchWindowSeconds: 120, busyDelaySeconds: 600, stuckWindowSeconds: 900, standbyEnabled: false, standbyEffective: false } }),
    // Stops (a section of Settings, read when it is asked for): the signals page, the roster and the people who set stops.
    StopWorkers: () => ({ teamRoster: { workers: [] } }),
    StopPeople: () => ({ app: { members: [] } }),
    // Channels (a section of Settings, read when it is asked for): the list, the register and the viewer's manage audit.
    // No shared memory, so no per-memory write audit is read.
    AppChannelsApp: () => ({ app: { id: 'a1', name: 'Team', urn: 'hrn:app:acme.com:team', organizationId: null, defaultChannel: null, sharedMemory: null } }),
    // Action register (a section of Settings, read when it is asked for): the asking Agent's options; no Agent is chosen, so no index.
    ActionRegisterAgentOptions: () => ({ app: { appAgents: [] }, workers: { total: 0, items: [] } }),
    RegisterEntriesByOwner: () => ({ registerEntries: { items: [], total: 0 } }),
  };
  return {
    ops,
    docs,
    opts,
    respond(document: string): Promise<unknown> {
      const op = operationOf(document);
      ops.push(op);
      docs[op] = document;
      const row = rows[op];
      if (!row) throw new Error(`stub client: no dispatch row for operation "${op}" — the App page load grew a query; add a row and place it in the tab table`);
      return Promise.resolve().then(row);
    },
  };
});

vi.mock('$lib/server/api', () => ({
  gqlClient: () => ({ request: (document: string) => h.respond(document) }),
}));

beforeEach(() => {
  h.ops.length = 0;
  h.opts.orgApp = false;
  h.opts.liveWorkerStop = false;
  h.opts.membersFail = false;
  h.opts.orgRefusal = null;
  h.opts.membersRefusal = null;
  h.opts.agentsRefused = false;
  h.opts.attached = 'ok';
});

async function loadPage(search: string) {
  const { load } = await import('./+page.server');
  return (await load({
    params: { appId: 'a1' },
    locals: { token: 'tok', user: { id: 'u1' } },
    url: new URL(`http://localhost/app/apps/a1${search}`),
    cookies: { get: () => undefined, set: () => {}, delete: () => {} },
    setHeaders: () => {},
  } as unknown as Parameters<typeof load>[0])) as Record<string, unknown>;
}

/** What the header and frame render on every tab: the App itself, the stop
 *  banner, and the Grants link (viewerManages). Worker names join the frame
 *  only when a live stop names a worker (below). */
const FRAME = ['App', 'AppViewerManages', 'TeamStopSignals'];

/** Each tab's own reads, from what its panel renders. */
const TAB_OPS: Record<string, string[]> = {
  // portal#2241: the frame's App read, plus the manage gate on its Edit in Settings link.
  profile: ['SelfCanManage'],
  // Team chat, chat list, author chips (staff), AI-config picker, writable memories.
  chats: ['Workers', 'TeamChatMessages', 'AppChatRootsPage', 'AppChannels', 'ChatAiConfigChoices', 'ResolveAiServiceConfigs', 'AppMemoryScope', 'AppAttachedMemories'],
  worklog: ['TeamWorkItems'],
  runs: ['AppRuns', 'AgentTasksApp', 'AppInstalledAgents', 'AppNodes', 'AppFlowsPage'],
  // The roster read is #2238's and stays as it landed there.
  staff: ['Workers', 'AppTeamRoster', 'AppInstallMarks'],
  members: ['AppMembers'],
  events: ['AppActivity'],
  usage: ['AppUsageAccounts'],
  agents: ['MyAgents', 'PublicAgents', 'MemberOrgIds', 'AppBootPointers', 'AppInstallMarks', 'SelfCanManage'],
  memory: ['AppNodesPage', 'AppMemoryScope', 'AppAttachedMemories', 'AppUserMemoryClasses', 'SelfCanManage'],
  keys: ['AppKeys', 'AppKeyScopes'],
  'ai-configs': ['AiServiceConfigs', 'SelfCanManage'],
  settings: ['Workers', 'AppChatbotAiConfig', 'AppSaturationAlarmWakeRoles', 'ChatAiConfigChoices', 'ResolveAiServiceConfigs', 'SelfCanManage', 'AppMemoryScope', 'AppAttachedMemories'],
  'node-role-templates': ['RoleTemplates', 'AppViewerManages', 'ConfigMemoryChoices'],
  secrets: ['AppSecrets', 'SecretChangeRequestState'],
  tickers: ['AppTickers', 'AppTickerSettings', 'AppDeliverySettings'],
  stops: ['TeamStopSignals', 'AppViewerManages', 'StopWorkers', 'StopPeople'],
  register: ['ActionRegisterAgentOptions'],
  channels: ['AppChannelsApp', 'AppChannels', 'RegisterEntriesByOwner', 'Workers', 'AppInstalledAgents', 'SelfCanManage'],
  client: ['SelfCanManage', 'AppKeys'],
};

const opSet = () => [...new Set(h.ops)].sort();
const expected = (tab: string) => [...new Set([...FRAME, ...TAB_OPS[tab]])].sort();
/** App Keys, AI Service Configs and Node-role templates are sections of Settings. A link that still says `?tab=keys` opens Settings with that
 *  section open, so its first screen is Settings' reads plus the section's own. */
const SECTION_TABS = ['keys', 'ai-configs', 'node-role-templates', 'secrets', 'tickers', 'stops', 'channels', 'register', 'agents'];
const expectedOpening = (tab: string) => SECTION_TABS.includes(tab)
  ? [...new Set([...FRAME, ...TAB_OPS.settings, ...TAB_OPS[tab]])].sort()
  : expected(tab);

describe('App page loader: the first screen only (portal#2240)', () => {
  it('has a read table row for every tab id the page can open', () => {
    expect(Object.keys(TAB_OPS).sort()).toEqual([...APP_TAB_IDS].sort());
  });

  it.each(['worklog', 'staff', 'profile'])('?tab=%s still carries the frame clock (terminalNow): the display clock seeds from it on any first tab', async (tab) => {
    const payload = await loadPage(`?tab=${tab}`);
    expect(typeof payload.terminalNow).toBe('string');
    expect(Number.isNaN(Date.parse(payload.terminalNow as string))).toBe(false);
  });

  it('opens the default (no ?tab=) as Profile: frame + Profile reads only', async () => {
    await loadPage('');
    expect(opSet()).toEqual(expected('profile'));
  });

  it.each([...APP_TAB_IDS])('opening ?tab=%s issues the frame reads and that tab\'s reads only', async (tab) => {
    await loadPage(`?tab=${tab}`);
    expect(opSet()).toEqual(expectedOpening(tab));
  });

  it('opening Settings with no section named reads no section data: a folded section costs no read', async () => {
    await loadPage('?tab=settings');
    expect(opSet()).toEqual(expected('settings'));
    expect(opSet()).not.toContain('AppKeys');
    expect(opSet()).not.toContain('AiServiceConfigs');
    expect(opSet()).not.toContain('AppSecrets');
    expect(opSet()).not.toContain('AppTickers');
    expect(opSet()).not.toContain('StopWorkers');
  });

  it.each(SECTION_TABS)('?tab=settings&section=%s reads that section with Settings', async (section) => {
    await loadPage(`?tab=settings&section=${section}`);
    expect(opSet()).toEqual(expectedOpening(section));
  });

  it('an org-owned App adds the org to the frame, and its picker reads to the Agents section only', async () => {
    h.opts.orgApp = true;
    await loadPage('?tab=worklog');
    expect(opSet()).toEqual([...FRAME, 'AppDetailOrg', 'TeamWorkItems'].sort());
    h.ops.length = 0;
    await loadPage('?tab=settings&section=agents');
    expect(opSet()).toEqual(
      [...new Set([...FRAME, ...TAB_OPS.settings, 'AppDetailOrg', 'AppOrgAgents', 'AppOrgAgentGrants', 'AppBootPointers', 'AppInstallMarks', 'SelfCanManage'])].sort(),
    );
  });

  // portal#1718 (ruling 0273): the org's members (every member with their email) were selected by the frame's org read on every open of an
  // org-owned App, though only the Memory tab's create offer and the AI Config section read the viewer's role from them.
  it('an org-owned App\'s frame org read selects no members, and no tab but Memory and AI Config asks for them', async () => {
    h.opts.orgApp = true;
    for (const tab of ['profile', 'worklog', 'chats', 'staff', 'members', 'agents', 'keys', 'client', 'runs', 'settings', 'node-role-templates']) {
      h.ops.length = 0;
      await loadPage(`?tab=${tab}`);
      expect(h.docs.AppDetailOrg, `?tab=${tab}`).not.toMatch(/\bmembers\b/);
      expect(opSet(), `?tab=${tab}`).not.toContain('AppOrgMembers');
    }
  });

  it.each(['memory', 'ai-configs'])('an org-owned App opening ?tab=%s reads the viewer\'s org role (its own request), and only then', async (tab) => {
    h.opts.orgApp = true;
    await loadPage(`?tab=${tab}`);
    expect(opSet()).toContain('AppOrgMembers');
    expect(h.docs.AppOrgMembers).toMatch(/\bmembers\b/);
  });

  it('?tab=settings&section=ai-configs on an org-owned App reads the role for the open section', async () => {
    h.opts.orgApp = true;
    await loadPage('?tab=settings&section=ai-configs');
    expect(opSet()).toContain('AppOrgMembers');
  });

  it('a personal App opening ?tab=memory or ?tab=ai-configs makes no members request', async () => {
    for (const tab of ['memory', 'ai-configs']) {
      h.ops.length = 0;
      const payload = await loadPage(`?tab=${tab}`);
      expect(opSet(), `?tab=${tab}`).not.toContain('AppOrgMembers');
      expect(payload.orgMembers ?? null).toBeNull();
    }
  });

  it('a failing members read fails the load (never an empty list that hides the controls)', async () => {
    h.opts.orgApp = true;
    h.opts.membersFail = true;
    await expect(loadPage('?tab=memory')).rejects.toBeDefined();
  });

  it('the Memory tab\'s create offer still follows the viewer\'s org role, now from the members read', async () => {
    h.opts.orgApp = true;
    const payload = await loadPage('?tab=memory');
    expect(payload.canCreateMemory).toBe(true);
    expect(payload.orgMembers).toEqual([{ id: 'm1', role: 'ADMIN', user: { id: 'u1' } }]);
  });

  it('a first load that does not read the members does not carry the key (it would overwrite a tab payload that did)', async () => {
    h.opts.orgApp = true;
    const payload = await loadPage('?tab=worklog');
    expect('orgMembers' in payload).toBe(false);
  });

  it('a live stop naming a worker brings the worker names into the frame, for the banner', async () => {
    h.opts.liveWorkerStop = true;
    await loadPage('?tab=worklog');
    expect(opSet()).toEqual([...FRAME, 'Workers', 'TeamWorkItems'].sort());
  });
});

async function loadTab(tab: string, hint = '&orgWithheld=1') {
  const { _loadAppPage } = await import('./+page.server');
  return (await _loadAppPage({
    params: { appId: 'a1' }, locals: { token: 'tok', user: { id: 'u1' } },
    url: new URL(`http://localhost/app/apps/a1?tab=${tab}${hint}`), cookies: { get: () => undefined }, setHeaders: () => {},
  } as never, { frame: false, tab })) as Record<string, unknown>;
}

describe('portal#2975: an outside member of an organization’s App', () => {
  const ORG_READS = ['AppOrgMembers', 'AppOrgAgents', 'AppOrgAgentGrants'];
  const outside = () => { h.opts.orgApp = true; h.opts.orgRefusal = 'FORBIDDEN'; };

  it.each(['profile', 'settings', 'client', 'memory', 'members', 'agents', 'ai-configs'])('?tab=%s loads with the organization withheld and reads nothing else through it', async (tab) => {
    outside();
    const payload = await loadPage(`?tab=${tab}`);
    expect(payload.org).toBeNull();
    for (const op of ORG_READS) expect(opSet()).not.toContain(op);
    expect(payload.orgMembers ?? null).toBeNull();
  });

  it('offers no agent pool and no memory create, and says why the pool is empty', async () => {
    outside();
    const agents = await loadPage('?tab=agents');
    expect(agents.availableAgents).toEqual([]);
    expect(agents.availableAgentsError).toBe(false);
    expect(agents.availableAgentsOrgWithheld).toBe(true);
    expect((await loadPage('?tab=memory')).canCreateMemory).toBe(false);
  });

  it.each(['agents', 'memory', 'ai-configs'])('the tab endpoint for %s reads nothing through the refused organization either', async (tab) => {
    outside();
    const payload = await loadTab(tab);
    for (const op of ORG_READS) expect(opSet()).not.toContain(op);
    expect(payload.orgMembers ?? null).toBeNull();
  });

  it('without the page’s hint the tab endpoint reads the role as before, and not the frame’s org', async () => {
    h.opts.orgApp = true;
    await loadTab('memory', '');
    expect(opSet()).toContain('AppOrgMembers');
    expect(opSet()).not.toContain('AppDetailOrg');
  });

  it.each(['memory', 'ai-configs'])('?tab=%s without the hint: a refused roster read answers withheld, not a failed tab', async (tab) => {
    h.opts.orgApp = true; h.opts.membersRefusal = 'FORBIDDEN';
    const payload = await loadTab(tab, '');
    expect(payload.orgMembers ?? null).toBeNull();
  });

  it('without the hint a refused agent pool reads as not loaded, not as none to add', async () => {
    h.opts.orgApp = true; h.opts.agentsRefused = true;
    expect((await loadTab('agents', '')).availableAgentsError).toBe(true);
  });

  it('on the page load a refused roster read after a readable organization still fails, as before', async () => {
    h.opts.orgApp = true; h.opts.membersRefusal = 'FORBIDDEN';
    await expect(loadPage('?tab=memory')).rejects.toMatchObject({ status: 404 });
  });

  it('an organization that does not exist is still a 404', async () => {
    h.opts.orgApp = true; h.opts.orgRefusal = 'ORGANIZATION_NOT_FOUND';
    await expect(loadPage('?tab=profile')).rejects.toMatchObject({ status: 404 });
  });

  it.each(['INTERNAL_SERVER_ERROR', 'UNAUTHENTICATED'])('%s on the organization read still fails the load', async (code) => {
    h.opts.orgApp = true; h.opts.orgRefusal = code;
    await expect(loadPage('?tab=profile')).rejects.toThrow('refused');
  });

  it('a member of the organization is unchanged', async () => {
    h.opts.orgApp = true;
    const payload = await loadPage('?tab=agents');
    expect(payload.org).toMatchObject({ name: 'Acme' });
    expect(payload.availableAgentsOrgWithheld).toBe(false);
    expect(opSet()).toContain('AppOrgAgents');
  });

  it('a user-owned App is unaffected', async () => {
    h.opts.orgRefusal = 'FORBIDDEN';
    const payload = await loadPage('?tab=agents');
    expect(opSet()).not.toContain('AppDetailOrg');
    expect(payload.availableAgentsOrgWithheld).toBe(false);
  });

  it('an org-detail tab (no option) still answers FORBIDDEN with a 404', async () => {
    h.opts.orgRefusal = 'FORBIDDEN';
    const { loadOrgDetail } = await import('$lib/server/org-detail');
    await expect(loadOrgDetail('tok', 'o1', 'query AppDetailOrg { organization { id } }')).rejects.toMatchObject({ status: 404 });
  });
});

// portal#2973: a failed attached-memories read is an explicit loader value that reaches the Memory tab by either route.
describe('portal#2973: the attached-memories read failing', () => {
  it('keeps the scope rows and says the read failed, on the page load', async () => {
    h.opts.attached = 'throws';
    const payload = await loadPage('?tab=memory');
    expect(payload.attachedMemoriesFailed).toBe(true);
    expect(payload.attachedMemoriesWithheld).toBe(false);
    expect((payload.appMemories as { id: string }[]).map((m) => m.id)).toEqual(['m-scope']);
  });

  it('both reads succeeding says neither', async () => {
    const payload = await loadPage('?tab=memory');
    expect(payload.attachedMemoriesFailed).toBe(false);
    expect(payload.attachedMemoriesWithheld).toBe(false);
  });

  it('a withheld answer is not a failed read', async () => {
    h.opts.attached = 'withheld';
    const payload = await loadPage('?tab=memory');
    expect(payload.attachedMemoriesWithheld).toBe(true);
    expect(payload.attachedMemoriesFailed).toBe(false);
  });

  it('a tab that never reads the attached memories does not claim the read failed', async () => {
    const payload = await loadPage('?tab=profile');
    expect(payload.attachedMemoriesFailed ?? false).toBe(false);
    expect(h.ops).not.toContain('AppAttachedMemories');
  });

  it('the tab endpoint carries the failure to a reader who switches to the Memory tab', async () => {
    h.opts.attached = 'throws';
    const full = await loadPage('?tab=memory');
    const groups = readGroupsFor('memory', { frame: false });
    expect(pickPayload(full, groups, { frame: false }).attachedMemoriesFailed).toBe(true);
  });

  it('a tab that does not render the Memory list does not carry the failure flag, so it cannot overwrite the Memory tab\'s', async () => {
    h.opts.attached = 'throws';
    const full = await loadPage('?tab=settings');
    expect('attachedMemoriesFailed' in pickPayload(full, readGroupsFor('settings', { frame: false }), { frame: false })).toBe(false);
  });
});
