// portal#3057: pins for the inherited-memory announcement guards that #3055's review showed
// were not held by a test (LOCAL F1, F2; BLIND F6). Test-only: no product behaviour changes.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SvelteMap } from 'svelte/reactivity';
import { mountComponent, type Mounted } from '$lib/test/mountComponent';
import LazyNodesBrowser from './LazyNodesBrowser.svelte';

const OWN = 'own-memory', BASE = 'private-base-one', OTHER = 'private-base-two';
const segment = (memoryId: string, loc: string, sourceMemoryName: string | null, hasNode = false) => ({
  id: `segment:${memoryId}:${loc}`, memoryId, loc, name: loc, description: null, nodeType: '', tags: [], hasNode, sourceMemoryName,
});
const page = (rows: unknown[]) => new Response(JSON.stringify({ rows, hasMore: false, endCursor: null, shadows: [] }));
let mounted: Mounted<Record<string, unknown>> | undefined;
const entries = (id: string) => [...mounted!.target.querySelectorAll(`[data-testid="${id}"] > span`)].map((s) => s.textContent);
const expandButtons = () => mounted!.target.querySelectorAll<HTMLButtonElement>('button[aria-label="Expand"]');
function mount(props: Record<string, unknown> = {}) {
  mounted = mountComponent(LazyNodesBrowser as never, { memoryId: OWN, ...props } as never) as Mounted<Record<string, unknown>>;
}
async function openAll(count: number) {
  await vi.waitFor(() => expect(expandButtons()).toHaveLength(count));
  for (const button of expandButtons()) button.click();
}
/** A fetch where every folder read fails and each name lookup is answered by `name`. */
function stubFetch(rows: unknown[], name: (ref: string) => Promise<Response>, lookups: string[] = []) {
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://localhost');
    if (url.pathname.endsWith('/nodes/memory-name')) {
      const ref = url.searchParams.get('ref') ?? '';
      lookups.push(ref);
      return name(ref);
    }
    if (url.pathname.endsWith('/nodes/children')) {
      return Promise.resolve(url.searchParams.get('parent') === '' ? page(rows) : new Response('unavailable', { status: 503 }));
    }
    throw new Error('unexpected endpoint');
  });
}
beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem('hadron:memoryBrowser:nodesPane', 'tree');
});
afterEach(() => { mounted?.unmount(); mounted = undefined; vi.unstubAllGlobals(); vi.restoreAllMocks(); });

// LOCAL F1. Mutant: drop `row.hasNode` from the skip in rememberBranchMemoryNames.
it('F1: a node-backed inherited row with no readable source name makes no name lookup', async () => {
  const lookups: string[] = [];
  stubFetch([segment(OWN, 'a', null), segment(BASE, 'a', null, true)], async () => new Response(JSON.stringify({ name: 'Atlas' })), lookups);
  mount();
  await openAll(2);
  // The node-backed result and its announcements still work: the row is ambiguous, so it takes the inherited fallback.
  await vi.waitFor(() => expect(entries('tree-failed')).toEqual(['Could not load folder a.', 'Could not load inherited folder a.']));
  expect(lookups).toEqual([]);
});

// LOCAL F2. Mutant: drop `if (alive)` from the lookup callback in rememberBranchMemoryNames.
// The update is observable: the view's name cache is a SvelteMap, and a settled lookup either writes it or does not.
it('F2: a name answer settling after destroy does not write the destroyed view’s name cache', async () => {
  let release!: (response: Response) => void;
  const lookups: string[] = [];
  stubFetch([segment(OWN, 'a', null), segment(BASE, 'a', null)], () => new Promise<Response>((resolve) => { release = resolve; }), lookups);
  const set = vi.spyOn(SvelteMap.prototype, 'set');
  mount();
  await vi.waitFor(() => expect(lookups).toEqual([BASE]));
  const baseWrites = () => set.mock.calls.filter(([key]) => key === BASE).length;
  // Before destroy only the reserving placeholder (null) has been written for the branch.
  const before = baseWrites();
  expect(before).toBe(1);
  mounted!.unmount(); mounted = undefined;
  release(new Response(JSON.stringify({ name: 'Atlas' })));
  // Let the response, its json() and the .then callback all run.
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(set.mock.calls.filter(([key, value]) => key === BASE && value === 'Atlas')).toEqual([]);
  expect(baseWrites()).toBe(before);
});

// BLIND F6a. Mutant: treat a null name as a usable source label (e.g. readTreeMemoryName returns String(body.name)).
// The reply's json() is instrumented so the assertions run only after the lookup's answer was consumed and its
// callback has had its turn; otherwise they could pass against the reserving null placeholder alone.
it('F6: a successful `name: null` reply falls back like an unreadable memory and never renders "null"', async () => {
  const lookups: string[] = [];
  let consumed!: () => void;
  const answered = new Promise<void>((resolve) => { consumed = resolve; });
  stubFetch([segment(OWN, 'a', null), segment(BASE, 'a', null)], async () => {
    const reply = new Response(JSON.stringify({ name: null }));
    const read = reply.json.bind(reply);
    reply.json = async () => { const body = await read(); consumed(); return body; };
    return reply;
  }, lookups);
  mount();
  await openAll(2);
  await vi.waitFor(() => expect(entries('tree-failed')).toHaveLength(2));
  await answered;
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(lookups).toEqual([BASE]);
  expect(entries('tree-failed')).toEqual(['Could not load folder a.', 'Could not load inherited folder a.']);
  expect(mounted!.target.textContent).not.toContain('null');
  expect(mounted!.target.textContent).not.toContain(BASE);
});

// BLIND F6c. Mutant: bypass the index (every inherited row ambiguous) or miscompute it (never ambiguous).
it('F6: the ambiguity index decides wording per folder: only a loc two memories share is named', async () => {
  stubFetch(
    [segment(OWN, 'shared', null), segment(BASE, 'shared', 'Atlas'), segment(BASE, 'solo', 'Atlas'), segment(OTHER, 'other', 'Beacon')],
    async () => new Response(JSON.stringify({ name: null })),
  );
  mount();
  await openAll(4);
  await vi.waitFor(() => expect(entries('tree-failed')).toHaveLength(4));
  expect(entries('tree-failed').sort()).toEqual([
    'Could not load folder other.',
    'Could not load folder shared from Atlas.',
    'Could not load folder shared.',
    'Could not load folder solo.',
  ]);
});
