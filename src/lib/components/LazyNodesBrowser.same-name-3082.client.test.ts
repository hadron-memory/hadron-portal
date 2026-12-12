/**
 * portal#3082 (red-first repro, not a fix): two inherited memories the viewer can read, with the SAME display
 * name and a folder at the SAME loc, get identical loading and failure announcements, so a screen-reader user
 * cannot tell which folder is meant. Neither test below passes on main; each states what a fix must make true.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mountComponent, type Mounted } from '$lib/test/mountComponent';
import LazyNodesBrowser from './LazyNodesBrowser.svelte';

const OWN = 'own-memory', ONE = 'private-base-one', TWO = 'private-base-two';
const segment = (memoryId: string, loc: string, sourceMemoryName: string | null) => ({
  id: `segment:${memoryId}:${loc}`, memoryId, loc, name: loc, description: null, nodeType: '', tags: [], hasNode: false, sourceMemoryName,
});
const page = (rows: unknown[]) => new Response(JSON.stringify({ rows, hasMore: false, endCursor: null, shadows: [] }));
let mounted: Mounted<Record<string, unknown>> | undefined;
let folderReply: () => Promise<Response>;
const entries = (id: string) => [...mounted!.target.querySelectorAll(`[data-testid="${id}"] > span`)].map((s) => s.textContent ?? '');
async function openAll() {
  mounted = mountComponent(LazyNodesBrowser as never, { memoryId: OWN } as never) as Mounted<Record<string, unknown>>;
  await vi.waitFor(() => expect(mounted!.target.querySelectorAll('button[aria-label="Expand"]')).toHaveLength(3));
  for (const button of mounted.target.querySelectorAll<HTMLButtonElement>('button[aria-label="Expand"]')) button.click();
}
beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem('hadron:memoryBrowser:nodesPane', 'tree');
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://localhost');
    if (url.pathname !== `/app/memories/${OWN}/nodes/children`) throw new Error('unexpected endpoint');
    // Both inherited memories are readable and both are called "Atlas".
    return url.searchParams.get('parent') === ''
      ? Promise.resolve(page([segment(OWN, 'a', null), segment(ONE, 'a', 'Atlas'), segment(TWO, 'a', 'Atlas')]))
      : folderReply();
  });
});
afterEach(() => { mounted?.unmount(); mounted = undefined; vi.unstubAllGlobals(); });

it('RED: two same-named readable inherited memories fail with different announcements', async () => {
  folderReply = async () => new Response('unavailable', { status: 503 });
  await openAll();
  await vi.waitFor(() => expect(entries('tree-failed')).toHaveLength(3));
  const inherited = entries('tree-failed').slice(1);
  // Today: ['Could not load folder a from Atlas.', 'Could not load folder a from Atlas.']
  expect(new Set(inherited).size).toBe(2);
});

it('RED: the same holds while they load', async () => {
  folderReply = () => new Promise<Response>(() => {});
  await openAll();
  await vi.waitFor(() => expect(entries('tree-loading')).toHaveLength(3));
  expect(new Set(entries('tree-loading').slice(1)).size).toBe(2);
});

it('CONTROL (green on main): distinct names stay distinct and the id is never spoken', async () => {
  folderReply = async () => new Response('unavailable', { status: 503 });
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://localhost');
    return url.searchParams.get('parent') === ''
      ? Promise.resolve(page([segment(OWN, 'a', null), segment(ONE, 'a', 'Atlas'), segment(TWO, 'a', 'Beacon')]))
      : folderReply();
  });
  await openAll();
  await vi.waitFor(() => expect(entries('tree-failed')).toHaveLength(3));
  expect(new Set(entries('tree-failed').slice(1)).size).toBe(2);
  expect(mounted!.target.querySelector('[data-testid="tree-failed"]')!.textContent).not.toContain(ONE);
});
