/**
 * portal#2859 (hadron-server#5661, #5952; hrn:node:hadronmemory.com:specs:cor:dmo:050:02) — a field the server WITHHOLDS from a plain member
 * answers `null`, and `null` is never a default: not `false`, `0`, `[]`, "OFF", "DENY", "USER_ID", "no
 * memories" and not "—". The page mounted twice, as a plain member of a USER-owned App (the 12 fields null)
 * and as a plain OUTSIDE member of an ORGANIZATION's App (the 12 plus the AI, shared-memory, roster and
 * organization fields null, `organizationId` set); and once as the owner, whose view must not change.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { setStubPage } from '$lib/test/stubs/app-stores';
import { resetNavigationCalls, resetNavigationGuards } from '$lib/test/stubs/app-navigation';
import Page from './+page.svelte';
import { pageData } from './app-page.fixture';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  vi.restoreAllMocks();
  resetNavigationCalls();
  resetNavigationGuards();
  window.history.replaceState({}, '', '/');
});

const WITHHELD_12 = {
  availableMemberRoles: null, agentTools: null, createUserPermission: null, identifyUserMethod: null,
  sessionTimeoutSeconds: null, sessionDormancyDays: null, agentSessionsExpire: null, anonymousTtlDays: null,
  trainingMode: null, surfaces: null, sweepMode: null, attachedMemories: null,
};
const OUTSIDE_MEMBER_EXTRA = {
  aiProvider: null, aiModel: null, hasAiApiKey: null, chatbotAiConfigId: null, sharedMemory: null,
  members: null, memberCount: null, organization: null, organizationId: 'o1', agents: null,
};
const OWNER_VALUES = {
  availableMemberRoles: ['owner', 'member'], agentTools: ['CLAUDE_CODE'], createUserPermission: 'EXPLICIT', identifyUserMethod: 'SECRET',
  sessionTimeoutSeconds: 1800, sessionDormancyDays: 30, agentSessionsExpire: true, anonymousTtlDays: 7,
  trainingMode: false, surfaces: ['chat'], sweepMode: 'OFF', memberCount: 4, organizationId: 'o1',
};

async function mountPage(tab: string, appOver: Record<string, unknown>, dataOver: Record<string, unknown> = {}, section = 'app', omit: string[] = []) {
  const url = `/app/apps/a1?tab=${tab}${tab === 'settings' ? `&section=${section}` : ''}`;
  setStubPage(`https://example.test${url}`, { appId: 'a1' });
  window.history.replaceState({}, '', url);
  const base = await pageData();
  const data = {
    ...base,
    app: { ...base.app, organizationId: 'o1', description: null, createdAt: '2026-01-02T03:04:05.000Z', updatedAt: '2026-02-03T04:05:06.000Z', expiresAt: null, ...appOver },
    initialTab: tab, ...dataOver,
  };
  for (const key of omit) delete (data as Record<string, unknown>)[key];
  const props = reactiveProps<Record<string, unknown>>({ data, form: null });
  const m = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await tick(3);
  return m.target;
}

const NOT_SHOWN = /not shown to you/i;
const MEMBER_VIEW = { role: 'READER', agentId: null };
const kinds: Array<[string, Record<string, unknown>, Record<string, unknown>]> = [
  ['a plain member of a user-owned App', { ...WITHHELD_12, ...MEMBER_VIEW, organizationId: null, memberCount: null, agents: null, chatbotAiConfigId: null }, { canManageApp: false, org: null, viewerManages: { kind: 'known', manages: false } }],
  ['a plain outside member of an organization’s App', { ...WITHHELD_12, ...OUTSIDE_MEMBER_EXTRA, ...MEMBER_VIEW }, { canManageApp: false, org: null, viewerManages: { kind: 'known', manages: false } }],
];
const rowOf = (target: HTMLElement, label: string) =>
  [...target.querySelectorAll('div')].find((d) => d.children.length === 2 && d.children[0]?.textContent?.trim() === label);

describe.each(kinds)('App settings, as %s', (_name, app, data) => {
  it('says "Not shown to you" for every withheld setting and offers no editor over them', async () => {
    const target = await mountPage('settings', app, data);
    const text = target.textContent ?? '';
    for (const label of ['User creation', 'Identify user by', 'Session timeout', 'Anonymous TTL']) {
      const row = rowOf(target, label);
      expect(row, `${label} row`).toBeTruthy();
      expect(row!.children[1]?.textContent?.trim(), label).toMatch(NOT_SHOWN);
    }
    // never a default and never a stringified null
    expect(text).not.toMatch(/\bnull\b|NaN|\bDENY\b|\bUSER_ID\b|0 seconds|0 days/);
    // a form that would submit those defaults over the withheld values is not offered
    expect(target.querySelector('form[action="?/update"]')).toBeNull();
    expect([...target.querySelectorAll('button')].some((b) => b.textContent?.trim() === 'Edit')).toBe(false);
  });

  it('shows no "Role: READER" row: App.role is a constant, not the member’s role', async () => {
    const target = await mountPage('settings', app, data);
    expect(rowOf(target, 'Role')).toBeUndefined();
    expect(target.textContent).not.toMatch(/Role\s*READER/);
  });
});

describe.each(kinds)('App profile, as %s', (_name, app, data) => {
  it('reads a withheld count as "Not shown", never "—" or 0', async () => {
    const target = await mountPage('profile', app, data);
    expect(target.querySelector('[data-testid="profile-member-count"]')?.textContent?.trim()).toMatch(NOT_SHOWN);
    expect(target.querySelector('[data-testid="profile-agent-count"]')?.textContent?.trim()).toMatch(NOT_SHOWN);
  });
});

describe('App profile, an outside member of an organization’s App', () => {
  it('names the organization as not shown, never as no organization', async () => {
    const [, app, data] = kinds[1];
    const target = await mountPage('profile', app, data);
    const row = rowOf(target, 'Owner organization');
    expect(row?.children[1]?.textContent?.trim()).toMatch(/an organization.*not shown to you/i);
    expect(row?.children[1]?.textContent?.trim()).not.toBe('—');
  });
});

describe('the owner’s view, with real values', () => {
  it('renders the settings exactly as today', async () => {
    const target = await mountPage('settings', { ...OWNER_VALUES, role: 'OWNER' }, { canManageApp: true, org: { id: 'o1', name: 'Acme', urn: 'hrn:org:acme.com' } });
    const text = target.textContent ?? '';
    expect(text).not.toMatch(NOT_SHOWN);
    expect(text).toContain('EXPLICIT');
    expect(text).toContain('SECRET');
    expect(text).toContain('1800 seconds');
    expect(text).toContain('7 days');
    expect([...target.querySelectorAll('button')].some((b) => b.textContent?.trim() === 'Edit')).toBe(true);
  });

  it('renders the profile counts as numbers', async () => {
    const target = await mountPage('profile', { ...OWNER_VALUES, role: 'OWNER', agents: [] }, { canManageApp: true, org: { id: 'o1', name: 'Acme', urn: 'hrn:org:acme.com' } });
    expect(target.querySelector('[data-testid="profile-member-count"]')?.textContent?.trim()).toBe('4');
    expect(target.querySelector('[data-testid="profile-agent-count"]')?.textContent?.trim()).toBe('0');
  });
});

describe('the chatbot AI config, for a manager whose App has none set', () => {
  // chatbotAiConfigId is null for "none set" AND for "withheld"; only the member projection tells them apart,
  // so a manager with an explicit null must still get the picker, never "Not shown to you".
  it('offers the picker and does not say it is withheld', async () => {
    const target = await mountPage('settings', { ...OWNER_VALUES, role: 'OWNER', chatbotAiConfigId: null, agentId: 'ag1', agent: { id: 'ag1', urn: 'hrn:agent:acme.com:scribe', name: 'Scribe', personaRole: 'writer' } }, { canManageApp: true, org: { id: 'o1', name: 'Acme', urn: 'hrn:org:acme.com' }, viewerManages: { kind: 'known', manages: true }, aiChoices: [{ id: 'c1', name: 'Default', provider: 'p', model: 'm' }], chatbotAiConfig: { ok: true, configId: null } }, 'chatbot-ai-config');
    expect(target.querySelector('[data-testid="chatbot-ai-config-withheld"]')).toBeNull();
    expect(target.querySelector('[data-section="chatbot-ai-config"] select')).not.toBeNull();
  });
});

describe.each(kinds)('App settings sections, as %s', (_name, app, data) => {
  it('says the sweep mode is not shown, never "OFF"', async () => {
    const target = await mountPage('settings', app, data, 'sweep-mode');
    expect(target.querySelector('[data-testid="sweep-mode-withheld"]')?.textContent?.trim()).toMatch(NOT_SHOWN);
  });

  it('says the chatbot AI config is not shown and offers no picker over it', async () => {
    const target = await mountPage('settings', { ...app, agentId: 'ag1', agent: { id: 'ag1', urn: 'hrn:agent:acme.com:scribe', name: 'Scribe', personaRole: 'writer' } }, data, 'chatbot-ai-config');
    expect(target.querySelector('[data-testid="chatbot-ai-config-withheld"]')?.textContent?.trim()).toMatch(NOT_SHOWN);
    expect(target.querySelector('[data-section="chatbot-ai-config"] select')).toBeNull();
  });
});

describe.each(kinds)('App client tab, as %s', (_name, app, data) => {
  it('says the plugin list is not shown instead of an empty set of unchecked boxes', async () => {
    const target = await mountPage('client', app, data);
    expect(target.querySelector('[data-testid="agent-tools-withheld"]')?.textContent?.trim()).toMatch(NOT_SHOWN);
    expect(target.querySelector('form[action="?/updateAgentTools"]')).toBeNull();
  });
});

describe('an open editor does not survive a switch to a withheld App (Jane F1, George F1)', () => {
  it('closes the settings form when the page receives an App whose settings are withheld', async () => {
    const url = '/app/apps/a1?tab=settings&section=app';
    setStubPage(`https://example.test${url}`, { appId: 'a1' });
    window.history.replaceState({}, '', url);
    const base = await pageData();
    const dataFor = (appOver: Record<string, unknown>, dataOver: Record<string, unknown>) => ({
      ...base, app: { ...base.app, organizationId: 'o1', description: null, createdAt: '2026-01-02T03:04:05.000Z', updatedAt: '2026-02-03T04:05:06.000Z', expiresAt: null, ...appOver },
      initialTab: 'settings', ...dataOver,
    });
    const props = reactiveProps<Record<string, unknown>>({ data: dataFor({ ...OWNER_VALUES, role: 'OWNER' }, { canManageApp: true }), form: null });
    const m = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
    mounted.push(m);
    await tick(3);
    [...m.target.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Edit')?.click();
    await tick(3);
    expect(m.target.querySelector('form[action="?/update"]'), 'the owner opens the editor').not.toBeNull();
    props.data = dataFor({ ...kinds[0][1], id: 'a2' }, kinds[0][2]);
    await tick(3);
    expect(m.target.querySelector('form[action="?/update"]')).toBeNull();
    expect(m.target.querySelector('button[type="submit"]')?.textContent ?? '').not.toMatch(/Save/);
  });
});

describe('portal#2975: the page for an outside member of an organization’s App', () => {
  afterEach(() => vi.unstubAllGlobals());
  const member = { ...WITHHELD_12, ...MEMBER_VIEW, organizationId: 'o1', memberCount: null, agents: [] };
  const outside = { canManageApp: false, org: null, viewerManages: { kind: 'known', manages: false } };

  it('shows the organization id and the withheld line, and no organization name', async () => {
    const target = await mountPage('profile', member, outside);
    const text = target.textContent ?? '';
    expect(text).toContain('An organization (not shown to you)');
    expect(text).toContain('o1');
    expect(text).not.toContain('Acme');
    expect(document.title).not.toContain('Acme');
    expect(target.querySelector('a[href^="/app/orgs/"]')).toBeNull();
  });

  it('says why no agent can be added, with no picker', async () => {
    const target = await mountPage('agents', member, { ...outside, availableAgents: [], availableAgentsOrgWithheld: true });
    expect(target.querySelector('[data-testid="add-agent-org-withheld"]')?.textContent).toMatch(/organization is not shown to you/);
    expect(target.querySelector('select[name="agentId"]')).toBeNull();
  });

  it('drops a stale hint once the page can read the organization', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (u: unknown) => { urls.push(String(u)); return new Response('{}', { status: 200 }); }));
    const target = await mountPage('profile', member, { ...outside, org: { id: 'o1', name: 'Acme', urn: 'hrn:org:acme.com' } }, 'app', ['appMemories', 'appNodes', 'appMemoryScope', 'orgMembers', 'canCreateMemory']);
    window.history.replaceState({}, '', '/app/apps/a1?orgWithheld=1');
    target.querySelector<HTMLElement>('#tab-memory')!.click();
    await tick(5);
    expect(urls.some((u) => u.includes('tab=memory'))).toBe(true);
    expect(urls.some((u) => u.includes('orgWithheld'))).toBe(false);
  });

  it('tells the tab endpoint the organization is withheld', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (u: unknown) => { urls.push(String(u)); return new Response('{}', { status: 200 }); }));
    // Without the memory tab's keys the page has to ask the tab endpoint for them, as after a first load of another tab.
    const target = await mountPage('profile', member, outside, 'app', ['appMemories', 'appNodes', 'appMemoryScope', 'orgMembers', 'canCreateMemory']);
    target.querySelector<HTMLElement>('#tab-memory')!.click();
    await tick(5);
    expect(urls.some((u) => u.includes('tab=memory') && u.includes('orgWithheld=1'))).toBe(true);
  });
});
