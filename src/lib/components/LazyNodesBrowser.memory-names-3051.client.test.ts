import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { tick } from 'svelte';
import { mountComponent, type Mounted } from '$lib/test/mountComponent';
import LazyNodesBrowser from './LazyNodesBrowser.svelte';

const OWN = 'own-memory', BASE = 'private-base-one', OTHER = 'private-base-two';
const segment = (memoryId: string, loc: string, sourceMemoryName: string | null) => ({
  id: `segment:${memoryId}:${loc}`, memoryId, loc, name: loc, description: null, nodeType: '', tags: [], hasNode: false, sourceMemoryName,
});
const page = (rows: unknown[]) => new Response(JSON.stringify({ rows, hasMore: false, endCursor: null, shadows: [] }));
const failure = () => new Response('unavailable', { status: 503 });
let mounted: Mounted<Record<string, unknown>> | undefined;
let rows: unknown[];
let folderReply: () => Promise<Response>;
const entries = (id: string) => [...mounted!.target.querySelectorAll(`[data-testid="${id}"] > span`)].map((s) => s.textContent);
async function openAll() {
  mounted = mountComponent(LazyNodesBrowser as never, { memoryId: OWN } as never) as Mounted<Record<string, unknown>>;
  await vi.waitFor(() => expect(mounted!.target.querySelectorAll('button[aria-label="Expand"]')).toHaveLength(rows.length));
  for (const button of mounted.target.querySelectorAll<HTMLButtonElement>('button[aria-label="Expand"]')) button.click();
}
beforeEach(() => {
  rows = [segment(OWN, 'a', null), segment(BASE, 'a', 'Atlas'), segment(OTHER, 'a', 'Beacon')];
  folderReply = async () => failure();
  window.localStorage.clear();
  window.localStorage.setItem('hadron:memoryBrowser:nodesPane', 'tree');
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://localhost');
    if (url.pathname !== `/app/memories/${OWN}/nodes/children`) throw new Error('unexpected endpoint');
    return url.searchParams.get('parent') === '' ? Promise.resolve(page(rows)) : folderReply();
  });
});
afterEach(() => { mounted?.unmount(); mounted = undefined; vi.unstubAllGlobals(); });

it('names two readable inherited memories in failure announcements while own wording stays unchanged', async () => {
  await openAll();
  await vi.waitFor(() => expect(entries('tree-failed')).toEqual(['Could not load folder a.', 'Could not load folder a from Atlas.', 'Could not load folder a from Beacon.']));
});
it('names two readable inherited memories in loading announcements', async () => {
  folderReply = () => new Promise<Response>(() => {});
  await openAll();
  await vi.waitFor(() => expect(entries('tree-loading')).toEqual(['Loading a…', 'Loading folder a from Atlas…', 'Loading folder a from Beacon…']));
});
it('falls back for an unreadable memory without displaying its ID', async () => {
  rows = [segment(OWN, 'a', null), segment(BASE, 'a', null), segment(OTHER, 'a', 'Beacon')];
  await openAll();
  await vi.waitFor(() => expect(entries('tree-failed')).toEqual(['Could not load folder a.', 'Could not load inherited folder a.', 'Could not load folder a from Beacon.']));
  expect(mounted!.target.innerHTML).not.toContain(BASE);
});
it('keeps unambiguous inherited wording even when its memory name is readable', async () => {
  rows = [segment(BASE, 'solo', 'Atlas')];
  await openAll();
  await vi.waitFor(() => expect(entries('tree-failed')).toEqual(['Could not load folder solo.']));
});
it('looks up each node-less inherited memory once per view and reuses the result', async () => {
  rows = [segment(OWN, 'a', null), segment(BASE, 'a', null), segment(OWN, 'b', null), segment(BASE, 'b', null)];
  const lookups: string[] = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://localhost');
    if (url.pathname.endsWith('/nodes/memory-name')) {
      lookups.push(url.searchParams.get('ref') ?? '');
      return new Response(JSON.stringify({ name: 'Atlas' }));
    }
    if (url.pathname.endsWith('/nodes/children')) return url.searchParams.get('parent') === '' ? page(rows) : failure();
    throw new Error('unexpected endpoint');
  });
  await openAll();
  await vi.waitFor(() => expect(entries('tree-failed')).toEqual(['Could not load folder a.', 'Could not load folder a from Atlas.', 'Could not load folder b.', 'Could not load folder b from Atlas.']));
  expect(lookups).toEqual([BASE]);
});
it('caches an unreadable name lookup and keeps the folder usable with the fallback', async () => {
  rows = [segment(OWN, 'a', null), segment(BASE, 'a', null), segment(OWN, 'b', null), segment(BASE, 'b', null)];
  let lookups = 0;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://localhost');
    if (url.pathname.endsWith('/nodes/memory-name')) { lookups++; return new Response(JSON.stringify({ name: null })); }
    if (url.pathname.endsWith('/nodes/children')) return url.searchParams.get('parent') === '' ? page(rows) : failure();
    throw new Error('unexpected endpoint');
  });
  await openAll();
  await vi.waitFor(() => expect(entries('tree-failed')).toEqual(['Could not load folder a.', 'Could not load inherited folder a.', 'Could not load folder b.', 'Could not load inherited folder b.']));
  expect(lookups).toBe(1);
  expect(mounted!.target.innerHTML).not.toContain(BASE);
});
it('aborts an in-flight branch lookup when the view is destroyed', async () => {
  rows = [segment(BASE, 'a', null)];
  let lookupSignal: AbortSignal | undefined;
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost');
    if (url.pathname.endsWith('/nodes/memory-name')) {
      lookupSignal = init?.signal ?? undefined;
      return new Promise<Response>((_resolve, reject) => lookupSignal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true }));
    }
    if (url.pathname.endsWith('/nodes/children')) return Promise.resolve(page(rows));
    throw new Error('unexpected endpoint');
  });
  mounted = mountComponent(LazyNodesBrowser as never, { memoryId: OWN } as never) as Mounted<Record<string, unknown>>;
  await vi.waitFor(() => expect(lookupSignal).toBeDefined());
  mounted.unmount(); mounted = undefined;
  expect(lookupSignal!.aborted).toBe(true);
});
it('a late source-name answer from the previous memory cannot enter the new view', async () => {
  let releaseOld!: (response: Response) => void;
  let markOldRead!: () => void;
  const oldRead = new Promise<void>((resolve) => { markOldRead = resolve; });
  const oldName = new Promise<Response>((resolve) => { releaseOld = resolve; });
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://localhost');
    const isOld = url.pathname.includes(`/memories/${OWN}/`);
    if (url.pathname.endsWith('/nodes/memory-name')) return isOld ? oldName : Promise.resolve(new Response(JSON.stringify({ name: 'New source' })));
    if (url.pathname.endsWith('/nodes/children')) {
      if (url.searchParams.get('parent') === '') return Promise.resolve(page([segment(isOld ? OWN : 'new-own', 'a', null), segment(BASE, 'a', null)]));
      return Promise.resolve(failure());
    }
    throw new Error('unexpected endpoint');
  });
  mounted = mountComponent(LazyNodesBrowser as never, { memoryId: OWN } as never) as Mounted<Record<string, unknown>>;
  await vi.waitFor(() => expect(mounted!.target.querySelectorAll('button[aria-label="Expand"]')).toHaveLength(2));
  mounted.unmount();
  mounted = mountComponent(LazyNodesBrowser as never, { memoryId: 'new-own' } as never) as Mounted<Record<string, unknown>>;
  await vi.waitFor(() => expect(mounted!.target.querySelectorAll('button[aria-label="Expand"]')).toHaveLength(2));
  for (const button of mounted.target.querySelectorAll<HTMLButtonElement>('button[aria-label="Expand"]')) button.click();
  await vi.waitFor(() => expect(entries('tree-failed')).toContain('Could not load folder a from New source.'));
  const oldResponse = new Response(JSON.stringify({ name: 'Old source' }));
  const readJson = oldResponse.json.bind(oldResponse);
  oldResponse.json = async () => { const body = await readJson(); markOldRead(); return body; };
  releaseOld(oldResponse);
  await oldRead;
  await tick();
  await tick();
  await vi.waitFor(() => expect(entries('tree-failed')).not.toContain('Could not load folder a from Old source.'));
  expect(entries('tree-failed')).toContain('Could not load folder a from New source.');
});
it('adds no unreadable source metadata to announcements or controls, preserving the existing node href', async () => {
  rows = [segment(OWN, 'a', null), { ...segment(BASE, 'a', null), id: 'existing-node', hasNode: true }, segment(OTHER, 'a', 'Beacon')];
  await openAll();
  await vi.waitFor(() => expect(entries('tree-failed')).toEqual(['Could not load folder a.', 'Could not load inherited folder a.', 'Could not load folder a from Beacon.']));
  expect(mounted!.target.textContent).not.toContain(BASE);
  const link = mounted!.target.querySelector<HTMLAnchorElement>('[data-testid="tree-node"]')!;
  expect(link.getAttribute('href')).toBe(`/app/memories/${BASE}/nodes/existing-node`);
  const occurrences = [...mounted!.target.querySelectorAll('*')].flatMap((element) =>
    [...element.attributes].filter((attr) => attr.value.includes(BASE)).map((attr) => ({ element, name: attr.name })));
  expect(occurrences).toEqual([{ element: link, name: 'href' }]);
});
it('a re-mounted view does not reuse a previous viewer’s readable memory name', async () => {
  let viewer = 1;
  const requests: number[] = [];
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://localhost');
    if (url.pathname.endsWith('/nodes/memory-name')) {
      requests.push(viewer);
      return Promise.resolve(new Response(JSON.stringify({ name: viewer === 1 ? 'Readable before' : null })));
    }
    if (url.pathname.endsWith('/nodes/children')) return Promise.resolve(url.searchParams.get('parent') === '' ? page([segment(OWN, 'a', null), segment(BASE, 'a', null)]) : failure());
    throw new Error('unexpected endpoint');
  });
  mounted = mountComponent(LazyNodesBrowser as never, { memoryId: OWN, viewerId: 'viewer-1' } as never) as Mounted<Record<string, unknown>>;
  await vi.waitFor(() => expect(mounted!.target.querySelectorAll('button[aria-label="Expand"]')).toHaveLength(2));
  for (const button of mounted.target.querySelectorAll<HTMLButtonElement>('button[aria-label="Expand"]')) button.click();
  await vi.waitFor(() => expect(entries('tree-failed')).toContain('Could not load folder a from Readable before.'));
  mounted.unmount();
  viewer = 2;
  mounted = mountComponent(LazyNodesBrowser as never, { memoryId: OWN, viewerId: 'viewer-2' } as never) as Mounted<Record<string, unknown>>;
  await vi.waitFor(() => expect(mounted!.target.querySelectorAll('button[aria-label="Expand"]')).toHaveLength(2));
  for (const button of mounted.target.querySelectorAll<HTMLButtonElement>('button[aria-label="Expand"]')) button.click();
  await vi.waitFor(() => expect(entries('tree-failed')).toEqual(['Could not load folder a.', 'Could not load inherited folder a.']));
  expect(mounted.target.textContent).not.toContain('Readable before');
  expect(requests).toEqual([1, 2]);
});
