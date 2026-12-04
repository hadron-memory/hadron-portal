/**
 * portal#2992: the notice that a request left in flight on node A may have gone through (portal#2966) was held by
 * the node route's own layout, so it was destroyed with that layout when the reader left `nodes/[nodeId]` for any
 * other route. The request is still ended at the move, so the reader got no answer and no notice. The notice is
 * held by the `/app` layout instead; these legs mount that real layout and leave the node page for a destination.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { page, setStubPage } from '$lib/test/stubs/app-stores';
import { beginEnhanced, kitAppliedResults, lastRequestSignal, resetKitAppliedResults } from '$lib/test/stubs/app-forms';
import { resetNavigationCalls } from '$lib/test/stubs/app-navigation';
import { NODE_BY_ID_QUERY, NODE_QUERY, NODE_REVISIONS_PAGE_QUERY, NODE_APPROVAL_QUERY } from '$lib/server/queries';
import { COMMENT_THREADS_QUERY, NODE_COMMENT_SUMMARY_QUERY, SELF_MEMORY_ACCESS_QUERY } from '$lib/server/comments';
import Harness from './AppShell.harness.svelte';
import { load } from './+page.server';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));
vi.mock('$lib/server/guards', () => ({ requireNonConsumer: vi.fn().mockResolvedValue(undefined) }));

const NODE_ROUTE_ID = '/app/memories/[id]/nodes/[nodeId]';
const A = { id: 'leaf-pk', loc: 'foo', name: 'Foo' };
const URN_A = 'hrn:node:acme.com:mem-a:foo';
const nodeA = {
  id: A.id, memoryId: 'mem-A', loc: A.loc, name: A.name, revision: 4,
  nodeType: 'info', alias: null, description: null, content: 'body', abstract: null,
  tokens: null, tags: [], seq: null, data: null, properties: null, ownerRepo: null,
  isRunnable: true, createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-10-01T00:00:00Z',
  outgoingEdges: [], incomingEdges: [],
  memory: { id: 'mem-A', urn: 'hrn:mem:acme.com:mem-a', name: 'Mem A', appId: null },
};
const PARENT = {
  graph: { id: 'mem-A', urn: 'hrn:mem:acme.com:mem-a', name: 'Mem A', class: 'knowledge', isEncrypted: false },
  graphNodes: [{ id: A.id, memoryId: 'mem-A', loc: A.loc, name: A.name, nodeType: 'info', tags: [] }],
  isConsumerMode: false,
  activeOrgId: 'org-1',
  user: { id: 'u1' },
};
const LAYOUT_DATA = {
  user: { id: 'u1', handle: 'tester', avatarUrl: null },
  activeOrgId: 'org-1',
  activeOrg: null,
  navOrgs: [],
  isConsumerMode: true,
  impersonation: null,
  nodeAdvice: [],
};

beforeEach(() => {
  mockRequest.mockReset();
  resetNavigationCalls();
  resetKitAppliedResults();
  setStubPage(`http://localhost/app/memories/mem-A/nodes/${A.id}`, { id: 'mem-A', nodeId: A.id });
  page.update((p) => ({ ...p, route: { id: NODE_ROUTE_ID }, data: { node: { id: A.id } } }));
  mockRequest.mockImplementation(async (doc: string) => {
    if (doc === NODE_BY_ID_QUERY || doc === NODE_QUERY) return { node: nodeA };
    if (doc === NODE_REVISIONS_PAGE_QUERY) return { nodeRevisionsPage: { items: [], total: 0, hasMore: false } };
    if (doc === COMMENT_THREADS_QUERY) return { commentThreads: { total: 0, items: [] } };
    if (doc === NODE_COMMENT_SUMMARY_QUERY) {
      return { node: { id: A.id, revision: 4, memory: { id: 'mem-A', urn: PARENT.graph.urn }, commentSummary: { openThreads: 0, resolvedThreads: 0, comments: 0, viewerOpenThreadId: null } } };
    }
    if (doc === SELF_MEMORY_ACCESS_QUERY) return { effectiveAccess: { canWrite: true, canManage: false } };
    if (doc === NODE_APPROVAL_QUERY) return { node: { id: A.id, revision: 4, approvalStatus: { state: 'SUPERSEDED', approval: { revision: 3, approvedAt: '2026-10-01T00:00:00Z', approvedBy: null, approvedByInfo: 'reviewer', hash: 'abc' } } } };
    return { memories: { items: [], total: 0 }, node: null, nodeRevisions: [] };
  });
});
const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  vi.unstubAllGlobals();
  while (mounted.length) mounted.pop()!.unmount();
  document.body.innerHTML = '';
});

async function settle() {
  for (let i = 0; i < 10; i++) await tick();
  flushSync();
}

async function mountShell() {
  const loaded = (await load({
    params: { id: 'mem-A', nodeId: A.id },
    locals: { token: 'tok', user: { id: 'u1' }, impersonation: null },
    url: new URL(`http://localhost/app/memories/mem-A/nodes/${A.id}`),
    parent: vi.fn().mockResolvedValue(PARENT),
  } as never)) as Record<string, unknown>;
  const data = { ...PARENT, ...loaded, testFlowApps: [], ancestorsKnown: true, breadcrumb: [{ label: A.name, path: A.loc, nodeId: A.id }] };
  const props = reactiveProps<Record<string, unknown>>({ data, layoutData: LAYOUT_DATA, form: null });
  const m = mountComponent(Harness as never, props as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  if (!m.target.isConnected) document.body.appendChild(m.target);
  await settle();
  return m.target;
}

/** The router's move to a route that is not a node page: the layout's outlet swaps, the app layout stays. */
async function leaveTo(routeId: string, path: string, params: Record<string, string>) {
  page.update((p) => ({ ...p, route: { id: routeId }, url: new URL(`http://localhost${path}`), params, data: {}, form: null }));
  await settle();
}

const notice = (t: HTMLElement) => t.querySelector<HTMLElement>('[data-testid="late-node-outcome"]');
const DESTINATIONS: ReadonlyArray<readonly [string, string, string, Record<string, string>]> = [
  ['a memory page', '/app/memories/[id]', '/app/memories/mem-A', { id: 'mem-A' }],
  ['another memory', '/app/memories/[id]', '/app/memories/mem-B', { id: 'mem-B' }],
  ['memory settings', '/app/memories/[id]/settings', '/app/memories/mem-A/settings', { id: 'mem-A' }],
  ['account settings', '/app/account', '/app/account', {}],
];

describe('the notice follows the reader out of the node route', () => {
  it.each(DESTINATIONS)('%s: shows A\'s name and Urn chip, the request is ended, nothing is applied', async (_n, routeId, path, params) => {
    const target = await mountShell();
    const form = target.querySelector<HTMLFormElement>('form[action="?/duplicate"]')!;
    const deliver = await beginEnhanced(form);
    const signal = lastRequestSignal(form);
    await leaveTo(routeId, path, params);
    expect(target.querySelector('[data-testid="other-route"]'), 'the destination rendered').not.toBeNull();
    expect(signal.aborted, 'A\'s request is ended at the move').toBe(true);
    const told = notice(target);
    expect(told, 'the destination tells its reader about A\'s request').not.toBeNull();
    expect(told!.textContent).toMatch(/still waiting when you left it/i);
    expect(told!.textContent).toMatch(/may or may not have gone through/i);
    expect(told!.textContent).toContain('Foo');
    expect(told!.innerHTML).toContain(`title="${URN_A}"`);
    expect(target.querySelector('[data-testid="late-node-outcome-region"]')?.getAttribute('aria-live')).toBeTruthy();
    void deliver;
    expect(kitAppliedResults).toEqual([]);
  });

  it('a request answered before the reader left is not reported anywhere', async () => {
    const target = await mountShell();
    const form = target.querySelector<HTMLFormElement>('form[action="?/duplicate"]')!;
    const deliver = await beginEnhanced(form);
    await deliver({ type: 'error', status: 500, error: new TypeError('Failed to fetch') } as never);
    await settle();
    await leaveTo('/app/memories/[id]/settings', '/app/memories/mem-A/settings', { id: 'mem-A' });
    expect(notice(target)).toBeNull();
  });

  it('is dismissible, and one entry is kept per node', async () => {
    const target = await mountShell();
    await beginEnhanced(target.querySelector<HTMLFormElement>('form[action="?/duplicate"]')!);
    await beginEnhanced(target.querySelector<HTMLFormElement>('form[action="?/convertToTask"]')!);
    await leaveTo('/app/memories/[id]', '/app/memories/mem-A', { id: 'mem-A' });
    expect(target.querySelectorAll('[data-testid="late-node-outcome"]')).toHaveLength(1);
    const dismiss = [...notice(target)!.querySelectorAll('button')].find((b) => /dismiss/i.test(b.textContent ?? ''))!;
    dismiss.click();
    flushSync();
    expect(notice(target)).toBeNull();
  });

  it('is not persisted: a fresh mount of the app shell starts with no notice and nothing in storage', async () => {
    const target = await mountShell();
    await beginEnhanced(target.querySelector<HTMLFormElement>('form[action="?/duplicate"]')!);
    await leaveTo('/app/account', '/app/account', {});
    expect(notice(target)).not.toBeNull();
    expect(localStorage.length + sessionStorage.length).toBe(0);
    while (mounted.length) mounted.pop()!.unmount();
    document.body.innerHTML = '';
    page.update((p) => ({ ...p, route: { id: NODE_ROUTE_ID }, url: new URL(`http://localhost/app/memories/mem-A/nodes/${A.id}`), params: { id: 'mem-A', nodeId: A.id }, data: { node: { id: A.id } } }));
    const again = await mountShell();
    expect(notice(again)).toBeNull();
  });
});
