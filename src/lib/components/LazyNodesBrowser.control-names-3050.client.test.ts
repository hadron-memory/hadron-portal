import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mountComponent, type Mounted } from '$lib/test/mountComponent';
import LazyNodesBrowser from './LazyNodesBrowser.svelte';

const OWN = 'mem-own', BASE = 'mem-base';
const segment = (memoryId: string, loc = 'shared') => ({ id: `segment:${memoryId}:${loc}`, loc, name: loc, description: null, nodeType: '', tags: [], memoryId, hasNode: false });
const page = (rows: unknown[], cursor: string | null = null) => new Response(JSON.stringify({ rows, hasMore: cursor !== null, endCursor: cursor, shadows: [] }));
const failure = () => new Response('unavailable', { status: 503 });
let mounted: Mounted<Record<string, unknown>> | undefined;
let replies: Response[];
let requests: string[];
let unexpected: string[];
let injectWrongPath: boolean;
const controls = (text: string) => [...mounted!.target.querySelectorAll<HTMLButtonElement>('button')].filter((b) => b.textContent?.trim() === text);
const expand = () => [...mounted!.target.querySelectorAll<HTMLButtonElement>('button[aria-label="Expand"]')];
async function open() {
  mounted = mountComponent(LazyNodesBrowser as never, { memoryId: OWN } as never) as Mounted<Record<string, unknown>>;
  await vi.waitFor(() => expect(expand()).toHaveLength(2));
  expand()[0].click(); expand()[1].click();
}
beforeEach(() => {
  replies = []; requests = []; unexpected = []; injectWrongPath = false;
  window.localStorage.clear();
  window.localStorage.setItem('hadron:memoryBrowser:nodesPane', 'tree');
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://localhost');
    if (injectWrongPath) url.pathname = '/wrong-path';
    expect(url.pathname).toBe(`/app/memories/${OWN}/nodes/children`);
    requests.push(url.search);
    if (url.searchParams.get('parent') === '') return page([segment(OWN), segment(BASE)]);
    return replies.shift() ?? failure();
  }));
});
afterEach(() => { mounted?.unmount(); mounted = undefined; vi.unstubAllGlobals(); });

it('names both same-loc Retry controls and each retries its own folder', async () => {
  replies.push(failure(), failure(), page([segment(BASE, 'shared:base')]), page([segment(OWN, 'shared:own')]));
  await open();
  await vi.waitFor(() => expect(controls('Retry')).toHaveLength(2));
  const [own, inherited] = controls('Retry');
  expect(own.getAttribute('aria-label')).toBe('Retry folder shared');
  expect(inherited.getAttribute('aria-label')).toBe('Retry inherited folder shared');
  inherited.click();
  await vi.waitFor(() => expect(controls('Retry')).toHaveLength(1));
  expect(controls('Retry')[0].getAttribute('aria-label')).toBe('Retry folder shared');
  expect(mounted!.target.textContent).toContain('shared:base');
  expect(mounted!.target.textContent).not.toContain('shared:own');
  const treeRows = [...mounted!.target.querySelectorAll<HTMLElement>('[data-testid="tree-list"] > li')];
  const ownRetryRow = controls('Retry')[0].closest('li')!;
  const baseChildRow = [...mounted!.target.querySelectorAll<HTMLElement>('[data-testid="tree-branch"]')]
    .find((el) => el.textContent?.trim() === 'shared:base')!.closest('li')!;
  const inheritedParentRow = treeRows.find((row) => row.querySelector('[data-testid="tree-branch"]')?.textContent?.trim() === 'shared' && row.textContent?.includes('inherited'))!;
  expect(treeRows.indexOf(ownRetryRow)).toBeLessThan(treeRows.indexOf(inheritedParentRow));
  expect(treeRows.indexOf(baseChildRow)).toBe(treeRows.indexOf(inheritedParentRow) + 1);
  own.click();
  await vi.waitFor(() => expect(controls('Retry')).toHaveLength(0));
  expect(mounted!.target.textContent).toContain('shared:own');
  expect(requests.filter((s) => s.includes('parent=shared'))).toHaveLength(4);
});

it('names same-loc Load more controls and preserves their cursors', async () => {
  replies.push(page([], 'own-cursor'), page([], 'base-cursor'), page([]), page([]));
  await open();
  await vi.waitFor(() => expect(controls('Load more nodes')).toHaveLength(2));
  const [own, inherited] = controls('Load more nodes');
  expect(own.getAttribute('aria-label')).toBe('Load more nodes in folder shared');
  expect(inherited.getAttribute('aria-label')).toBe('Load more nodes in inherited folder shared');
  inherited.click(); own.click();
  await vi.waitFor(() => expect(requests.filter((s) => s.includes('after=')).length).toBe(2));
  expect(requests.filter((s) => s.includes('after='))).toEqual(['?parent=shared&after=base-cursor', '?parent=shared&after=own-cursor']);
});

it('keeps unambiguous inherited controls useful', async () => {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://localhost');
    expect(url.pathname).toBe(`/app/memories/${OWN}/nodes/children`);
    return url.searchParams.get('parent') === '' ? page([segment(BASE)]) : failure();
  });
  mounted = mountComponent(LazyNodesBrowser as never, { memoryId: OWN } as never) as Mounted<Record<string, unknown>>;
  await vi.waitFor(() => expect(expand()).toHaveLength(1));
  expand()[0].click();
  await vi.waitFor(() => expect(controls('Retry')).toHaveLength(1));
  expect(controls('Retry')[0].getAttribute('aria-label')).toBe('Retry inherited folder shared');
});

it('keeps top-level Retry and Load more meaningful and working', async () => {
  let calls = 0;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://localhost');
    expect(url.pathname).toBe(`/app/memories/${OWN}/nodes/children`);
    expect(url.searchParams.get('parent')).toBe('');
    calls++;
    if (calls === 1) return failure();
    if (calls === 3) expect(url.searchParams.get('after')).toBe('top-next');
    return calls === 2 ? page([segment(OWN)], 'top-next') : page([segment(OWN, 'another')]);
  });
  mounted = mountComponent(LazyNodesBrowser as never, { memoryId: OWN } as never) as Mounted<Record<string, unknown>>;
  await vi.waitFor(() => expect(controls('Retry')).toHaveLength(1));
  expect(controls('Retry')[0].getAttribute('aria-label')).toBe('Retry');
  controls('Retry')[0].click();
  await vi.waitFor(() => expect(controls('Load more nodes')).toHaveLength(1));
  expect(controls('Load more nodes')[0].getAttribute('aria-label')).toBe('Load more nodes');
  controls('Load more nodes')[0].click();
  await vi.waitFor(() => expect(expand()).toHaveLength(2));
  expect(calls).toBe(3);
});

it('reports a wrong request path outside the caught fetch', async () => {
  injectWrongPath = true;
  mounted = mountComponent(LazyNodesBrowser as never, { memoryId: OWN } as never) as Mounted<Record<string, unknown>>;
  await vi.waitFor(() => expect(controls('Retry')).toHaveLength(1));
  expect(unexpected).toEqual(['/wrong-path']);
});
