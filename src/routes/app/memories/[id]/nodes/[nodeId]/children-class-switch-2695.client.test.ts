/**
 * portal#2695: the node page's Children section has the Knowledge / Instructions switch, so a builder can reach the
 * instruction children of a node and come back. The section stays reachable after a choice that left it empty, since
 * the switch lives in it; with no choice and no children the tab is absent, as it always was.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { resetStubPage, setStubPage } from '$lib/test/stubs/app-stores';
import { navigationCalls, resetNavigationCalls } from '$lib/test/stubs/app-navigation';
import { NODE_BY_ID_QUERY, NODE_QUERY, NODE_REVISIONS_PAGE_QUERY } from '$lib/server/queries';
import Page from './+page.svelte';
import { load } from './+page.server';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));
vi.mock('$lib/server/guards', () => ({ requireNonConsumer: vi.fn().mockResolvedValue(undefined) }));

const NODE = {
  id: 'leaf-pk', memoryId: 'mem-A', loc: 'foo', name: 'Foo', revision: 4,
  nodeType: 'info', alias: null, description: null, content: null, abstract: null,
  tokens: null, tags: [], seq: null, data: null, properties: null, objectType: null, ownerRepo: null,
  isRunnable: false, createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-10-01T00:00:00Z',
  outgoingEdges: [], incomingEdges: [],
};
const PARENT = {
  canWriteMemory: true,
  graph: { id: 'mem-A', urn: 'hrn:mem:acme.com:mem-a', name: 'Mem A', class: 'knowledge', isEncrypted: false, schema: null },
  isConsumerMode: false, activeOrgId: 'org-1', user: { id: 'u1' },
};
const row = (loc: string, nodeType = 'info') => ({
  id: `id-${loc}`, memoryId: 'mem-A', loc: `foo:${loc}`, name: `N-${loc}.`, description: null, nodeType, tags: [], seq: null, isRunnable: null, openThreads: 0,
});

beforeEach(() => {
  mockRequest.mockReset();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  resetNavigationCalls();
  setStubPage('http://localhost/app/memories/mem-A/nodes/leaf-pk?tab=children', { id: 'mem-A', nodeId: 'leaf-pk' });
});
const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); vi.unstubAllGlobals(); resetStubPage(); });

async function mountPage(extra: Record<string, unknown>) {
  mockRequest.mockImplementation(async (doc: string) => {
    if (doc === NODE_BY_ID_QUERY || doc === NODE_QUERY) return { node: NODE };
    if (doc === NODE_REVISIONS_PAGE_QUERY) return { nodeRevisionsPage: { items: [], total: 0, hasMore: false } };
    return { memories: { items: [], total: 0 }, node: null, nodeRevisions: [], nodeBatch: { nodes: [], unavailable: [], omitted: [], truncated: false }, findNodes: { total: null, hits: [] } };
  });
  const loaded = (await load({
    params: { id: 'mem-A', nodeId: 'leaf-pk' }, locals: { token: 'tok' },
    url: new URL('http://localhost/app/memories/mem-A/nodes/leaf-pk?tab=children'), parent: vi.fn().mockResolvedValue(PARENT),
  } as never)) as Record<string, unknown>;
  const data = { ...PARENT, ...loaded, childrenHasMore: false, childrenUnavailable: false, ...extra };
  const m = mountComponent(Page as never, reactiveProps<Record<string, unknown>>({ data, form: null }) as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await tick(); flushSync();
  const tab = Array.from(m.target.querySelectorAll('button')).find((b) => b.textContent?.trim().startsWith('Children'));
  tab?.click();
  await tick(); flushSync();
  return { ...m, tab };
}
const sw = (t: HTMLElement) => t.querySelector<HTMLElement>('[data-testid="node-class-switch"]');
const pressed = (t: HTMLElement) => [...(sw(t)?.querySelectorAll('button') ?? [])].filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent?.trim());

it('the section has the switch, on the view the loader read in', async () => {
  const { target } = await mountPage({ children: [row('a')], classView: 'knowledge', classViewChosen: false });
  expect(sw(target)).not.toBeNull();
  expect(pressed(target)).toEqual(['Knowledge']);
});

it('a chosen view that left the section empty keeps the tab and the switch, and says what is empty', async () => {
  const { target, tab } = await mountPage({ children: [], classView: 'instructions', classViewChosen: true });
  expect(tab).toBeDefined();
  expect(pressed(target)).toEqual(['Instructions']);
  expect(target.textContent).toMatch(/No instruction children/);
});

it('only the other view having children keeps the tab and the switch on a fresh visit', async () => {
  const { target, tab } = await mountPage({ children: [], classView: 'knowledge', classViewChosen: false, otherViewHasChildren: true });
  expect(tab).toBeDefined();
  expect(sw(target)).not.toBeNull();
});

it('a failed read under a chosen view says unavailable, never that the view is empty', async () => {
  const { target } = await mountPage({ children: null, childrenUnavailable: true, classView: 'instructions', classViewChosen: true });
  expect(target.querySelector('[data-testid="children-unavailable-view"]')).not.toBeNull();
  expect(target.textContent).not.toMatch(/No instruction children/);
});

it('Reorder is offered in Knowledge and not in Instructions, which shows a class and not the whole sibling set', async () => {
  const seqRow = (loc: string) => ({ ...row(loc), seq: 1 });
  const k = await mountPage({ children: [seqRow('a')], classView: 'knowledge', classViewChosen: false });
  expect([...k.target.querySelectorAll('button')].some((b) => b.textContent?.trim() === 'Reorder')).toBe(true);
  const i = await mountPage({ children: [seqRow('a')], classView: 'instructions', classViewChosen: true });
  expect([...i.target.querySelectorAll('button')].some((b) => b.textContent?.trim() === 'Reorder')).toBe(false);
});

it('with no children and no choice the tab is absent, as it always was', async () => {
  const { tab } = await mountPage({ children: [], classView: 'knowledge', classViewChosen: false });
  expect(tab).toBeUndefined();
});

it('picking the other view navigates to the same tab with class= in the URL', async () => {
  const { target } = await mountPage({ children: [row('a')], classView: 'knowledge', classViewChosen: false });
  [...sw(target)!.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Instructions')!.click();
  flushSync();
  const call = navigationCalls.find((c) => c.fn === 'goto');
  expect(call).toBeDefined();
  const url = new URL(String(call!.args[0]), 'http://localhost');
  expect(url.pathname).toBe('/app/memories/mem-A/nodes/leaf-pk');
  expect(url.searchParams.get('class')).toBe('instructions');
  expect(url.searchParams.get('tab')).toBe('children');
});

it('the node page says which class the node is in, in words', async () => {
  const { target } = await mountPage({ children: [row('a')], classView: 'knowledge', classViewChosen: false });
  const header = target.querySelector('h1')!.parentElement!;
  expect(header.querySelector('[data-testid="node-class-badge"]')?.textContent).toBe('Knowledge');
});
