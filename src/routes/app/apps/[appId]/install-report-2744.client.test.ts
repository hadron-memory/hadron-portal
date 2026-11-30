import { afterEach, expect, it, vi } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { setStubPage } from '$lib/test/stubs/app-stores';
import { emptyRegions, regionHolding } from '$lib/test/liveRegionPin';
import { beginEnhanced, submitEnhancedWithResult, resetKitAppliedResults } from '$lib/test/stubs/app-forms';
import Page from './+page.svelte';
import { pageData } from './app-page.fixture';

// portal#2744 items 1, 5, 7 on the App page. The announcement lands in a status region that was mounted empty;
// a report belongs to the App it was made for and to the action that made it.
let mounted: Mounted<Record<string, unknown>> | undefined;
afterEach(() => { mounted?.unmount(); mounted = undefined; vi.unstubAllGlobals(); resetKitAppliedResults(); });
const report = { written: [{ requestNodeId: 'node-w', grantId: 'grant-w' }], alreadyPending: [], skipped: [{ requestNodeId: 'node-s', reason: 'NOT_ALLOWED' }] };
const POSTED = (data: Awaited<ReturnType<typeof pageData>>, message: Record<string, unknown>, id?: string) => ({ ...data.addAgentForm, id: id ?? data.addAgentForm.id, data: { ...data.addAgentForm.data, _kind: 'addAgent', agentId: 'agent-1' }, message });
async function open(appId = 'a1') {
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('{}', { status: 200 }))));
  setStubPage(`https://example.test/app/apps/${appId}?tab=agents`, { appId });
  window.history.replaceState({}, '', `/app/apps/${appId}?tab=agents`);
  const base = await pageData();
  const agentOne = { id: 'ag1', urn: 'hrn:agent:acme.com:scribe', name: 'Scribe', personaRole: 'writer' };
  const data = { ...base, initialTab: 'agents', app: { ...base.app, id: appId, agentId: 'ag1', agent: { ...agentOne, installationPolicy: { memberRoles: [], maxMembers: 'unlimited' } }, agents: [agentOne], memberCount: 0, availableMemberRoles: [], createUserPermission: 'DENY', identifyUserMethod: 'USER_ID', sessionTimeoutSeconds: 3600, anonymousTtlDays: 14, createdAt: '2026-01-01T00:00:00.000Z' },
    availableAgents: [{ id: 'ag3', urn: 'hrn:agent:acme.com:extra', name: 'Extra' }], user: { id: 'u1' }, bootPointerAppKey: appId } as unknown as typeof base;
  const props = reactiveProps<Record<string, unknown>>({ data, form: null });
  mounted = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  await tick(3);
  return { root: mounted.target, data, props };
}
const formId = (f: HTMLFormElement) => f.querySelector<HTMLInputElement>('input[name="__superform_id"]')?.value;
const post = (root: HTMLElement, data: Awaited<ReturnType<typeof pageData>>, message: Record<string, unknown>) => { const f = addForm(root); return submitEnhancedWithResult(f, { type: 'success', status: 200, data: { form: POSTED(data, message, formId(f)) } }); };
const addForm = (root: HTMLElement) => root.querySelector<HTMLFormElement>('form[action$="/addAgent"]')!;

it('item 1: the report outcome is announced in a status region that was mounted empty', async () => {
  const { root, data } = await open();
  const form = addForm(root);
  const before = emptyRegions(root);
  await post(root, data, { type: 'success', text: 'Agent linked.', grantAppId: 'a1', grantRequests: report });
  await tick(3);
  const region = regionHolding(root, 'pending signature');
  expect(before).toContain(region);
  expect(region.textContent).toMatch(/1 .*written/i);
  expect(region.textContent).toMatch(/1 .*skipped/i);
});

it('item 5: a report made on one App is not shown again on arriving back from another', async () => {
  const { root, data, props } = await open('a1');
  await post(root, data, { type: 'success', text: 'Agent linked.', grantAppId: 'a1', grantRequests: report });
  await tick(3);
  expect(root.textContent).toContain('node-w');
  const other = { ...data, app: { ...data.app, id: 'b2', name: 'B', urn: 'hrn:app:acme.com:b' } };
  props.data = other; await tick(3);
  expect(root.textContent).not.toContain('node-w');
  props.data = data; await tick(3);
  expect(root.textContent).not.toContain('node-w');
});

it('item 5: another action on the page retires the report', async () => {
  const { root, data } = await open('a1');
  await post(root, data, { type: 'success', text: 'Agent linked.', grantAppId: 'a1', grantRequests: report });
  await tick(3);
  expect(root.textContent).toContain('node-w');
  const unlink = root.querySelector<HTMLFormElement>('form[action$="/removeAgent"]')!;
  await submitEnhancedWithResult(unlink, { type: 'success', status: 200, data: { form: { ...data.removeAgentForm, message: { type: 'success', text: 'Agent unlinked.' } } } });
  await tick(3);
  expect(root.textContent).not.toContain('node-w');
});

it('item 7: the unavailable notice carries its own link to the App grants, apart from the Grants tab', async () => {
  const { root, data } = await open('a1');
  await post(root, data, { type: 'success', text: 'Agent linked.', grantAppId: 'a1' });
  await tick(3);
  const region = regionHolding(root, 'grant request report is unavailable');
  expect(region.querySelector('a[href="/app/apps/a1/grants"]')).not.toBeNull();
});

it('item 6: two installs in a row each show their own report, the second replacing the first', async () => {
  const { root, data } = await open();
  await post(root, data, { type: 'success', text: 'Agent linked.', grantAppId: 'a1', grantRequests: report });
  expect(root.textContent).toContain('node-w');
  const second = { written: [], alreadyPending: [{ requestNodeId: 'node-second', grantId: 'grant-second' }], skipped: [] };
  await post(root, data, { type: 'success', text: 'Agent linked.', grantAppId: 'a1', grantRequests: second });
  await tick(3);
  expect(root.textContent).toContain('node-second');
  expect(root.textContent).not.toContain('node-w');
});

it('item 5: starting another install retires the previous report before the answer arrives', async () => {
  const { root, data } = await open();
  await post(root, data, { type: 'success', text: 'Agent linked.', grantAppId: 'a1', grantRequests: report });
  expect(root.textContent).toContain('node-w');
  await beginEnhanced(addForm(root));
  await tick(2);
  expect(root.textContent).not.toContain('node-w');
});

it('shows one empty outcome while retaining the grant requests section', async () => {
  const { root, data } = await open();
  await post(root, data, { type: 'success', text: 'Agent linked.', grantAppId: 'a1', grantRequests: { written: [], alreadyPending: [], skipped: [] } });
  await tick(3);
  expect(root.querySelector('section[aria-label="Grant requests"]')).not.toBeNull();
  expect([...root.querySelectorAll('p')].filter(p => p.textContent?.trim() === 'No grant requests were reported.')).toHaveLength(1);
});
