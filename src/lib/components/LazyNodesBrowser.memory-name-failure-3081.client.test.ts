// portal#3081 (F4): a failed name lookup is retried once; an unreadable memory never is.
// Bound: at most 2 requests per distinct source memory per view.
// Mutants: no retry cap (loop), cache a failure as unreadable (no retry), retry an unreadable answer,
// drop the `alive` guard or the timer clear on destroy.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SvelteMap } from 'svelte/reactivity';
import { captureUnhandledRejections, mountComponent, wait, type Mounted } from '$lib/test/mountComponent';
import LazyNodesBrowser from './LazyNodesBrowser.svelte';

const OWN = 'own-memory', BASE = 'private-base-one';
const segment = (memoryId: string, loc: string) => ({
  id: `segment:${memoryId}:${loc}`, memoryId, loc, name: loc, description: null, nodeType: '', tags: [], hasNode: false, sourceMemoryName: null,
});
const page = (rows: unknown[]) => new Response(JSON.stringify({ rows, hasMore: false, endCursor: null, shadows: [] }));
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const FAILED = () => json({ name: null, failed: true }, 502);
const RETRY_WAIT = 1800;
let mounted: Mounted<Record<string, unknown>> | undefined;
let lookups: number;
const entries = (id: string) => [...mounted!.target.querySelectorAll(`[data-testid="${id}"] > span`)].map((s) => s.textContent);
function stub(answers: Array<() => Response | Promise<Response>>) {
  lookups = 0;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://localhost');
    if (url.pathname.endsWith('/nodes/memory-name')) { const answer = answers[Math.min(lookups, answers.length - 1)]; lookups++; return answer(); }
    if (url.pathname.endsWith('/nodes/children')) return url.searchParams.get('parent') === '' ? page([segment(OWN, 'a'), segment(BASE, 'a')]) : new Response('x', { status: 503 });
    throw new Error('unexpected endpoint');
  });
}
async function mountAndOpen(props: Record<string, unknown> = {}) {
  mounted = mountComponent(LazyNodesBrowser as never, { memoryId: OWN, ...props } as never) as Mounted<Record<string, unknown>>;
  await vi.waitFor(() => expect(mounted!.target.querySelectorAll('button[aria-label="Expand"]')).toHaveLength(2));
  for (const b of mounted.target.querySelectorAll<HTMLButtonElement>('button[aria-label="Expand"]')) b.click();
  await vi.waitFor(() => expect(entries('tree-failed')).toHaveLength(2));
}
const FALLBACK = ['Could not load folder a.', 'Could not load inherited folder a.'];
beforeEach(() => { window.localStorage.clear(); window.localStorage.setItem('hadron:memoryBrowser:nodesPane', 'tree'); });
afterEach(() => { mounted?.unmount(); mounted = undefined; vi.unstubAllGlobals(); });

it('a failed lookup is retried once, and a second failure ends at 2 requests with the fallback', async () => {
  stub([FAILED]);
  await mountAndOpen();
  await wait(RETRY_WAIT);
  await wait(RETRY_WAIT);
  expect(lookups).toBe(2);
  expect(entries('tree-failed')).toEqual(FALLBACK);
});
it.each([
  ['a gateway 5xx', () => new Response('bad gateway', { status: 503 })],
  ['a network error', () => Promise.reject(new TypeError('Failed to fetch'))],
  ['a malformed 200 body', () => new Response('<html>', { status: 200 })],
])('%s is a failure and is retried once', async (_name, answer) => {
  stub([answer as () => Response]);
  await mountAndOpen();
  await wait(RETRY_WAIT);
  expect(lookups).toBe(2);
});
it.each([
  ['an unreadable memory (200 null)', () => json({ name: null })],
  ['a 401', () => json({ name: null }, 401)],
  ['a 400', () => json({ name: null }, 400)],
])('%s makes exactly one request and is not retried', async (_name, answer) => {
  stub([answer]);
  await mountAndOpen();
  await wait(RETRY_WAIT);
  expect(lookups).toBe(1);
  expect(entries('tree-failed')).toEqual(FALLBACK);
});
it('a retry that succeeds sets the name (today’s late-name behaviour is unchanged)', async () => {
  stub([FAILED, () => json({ name: 'Atlas' })]);
  await mountAndOpen();
  await vi.waitFor(() => expect(entries('tree-failed')).toEqual(['Could not load folder a.', 'Could not load folder a from Atlas.']), { timeout: 4000 });
  expect(lookups).toBe(2);
});
it('teardown during the retry delay aborts it: no second request, no write, no unhandled rejection', async () => {
  stub([FAILED, () => json({ name: 'Atlas' })]);
  await mountAndOpen();
  const caught = await captureUnhandledRejections(async () => {
    mounted!.unmount(); mounted = undefined;
    await wait(RETRY_WAIT);
  });
  expect(lookups).toBe(1);
  expect(caught).toEqual([]);
});
it('a viewer change after a failure starts a fresh chain, not the previous viewer’s cached failure', async () => {
  stub([FAILED]);
  await mountAndOpen({ viewerId: 'viewer-1' });
  await wait(RETRY_WAIT);
  expect(lookups).toBe(2);
  mounted!.unmount();
  stub([() => json({ name: 'Atlas' })]);
  await mountAndOpen({ viewerId: 'viewer-2' });
  await vi.waitFor(() => expect(entries('tree-failed')).toEqual(['Could not load folder a.', 'Could not load folder a from Atlas.']));
  expect(lookups).toBe(1);
});
it('teardown while the retry request is in flight aborts it; its late answer writes nothing and rejects nothing', async () => {
  let signal: AbortSignal | undefined;
  let release!: (response: Response) => void;
  lookups = 0;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost');
    if (url.pathname.endsWith('/nodes/memory-name')) {
      lookups++;
      if (lookups === 1) return FAILED();
      signal = init?.signal ?? undefined;
      return new Promise<Response>((resolve) => { release = resolve; });
    }
    if (url.pathname.endsWith('/nodes/children')) return url.searchParams.get('parent') === '' ? page([segment(OWN, 'a'), segment(BASE, 'a')]) : new Response('x', { status: 503 });
    throw new Error('unexpected endpoint');
  });
  const set = vi.spyOn(SvelteMap.prototype, 'set');
  await mountAndOpen();
  await vi.waitFor(() => expect(lookups).toBe(2), { timeout: 4000 });
  const writes = () => set.mock.calls.filter(([key]) => key === BASE).length;
  const before = writes();
  const caught = await captureUnhandledRejections(async () => {
    mounted!.unmount(); mounted = undefined;
    expect(signal?.aborted).toBe(true);
    release(json({ name: 'Atlas' }));
    await wait(30);
  });
  expect(caught).toEqual([]);
  expect(writes()).toBe(before);
  expect(set.mock.calls.filter(([key, value]) => key === BASE && value === 'Atlas')).toEqual([]);
  set.mockRestore();
});
