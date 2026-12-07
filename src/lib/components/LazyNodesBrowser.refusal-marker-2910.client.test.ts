/**
 * portal#2910: a saved view's property filter or sort that the server refused stays dropped when the
 * view is reopened or the tab remounts with it active (a per-session marker, no stored-view rewrite).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, wait, type Mounted } from '$lib/test/mountComponent';
import { nodesListKey } from '$lib/nodes-tab-views';
import { localStorageViewStore } from '$lib/table/localStorageViewStore';
import type { SavedView } from '$lib/table/savedView';
import LazyNodesBrowser from './LazyNodesBrowser.svelte';

const MEM = 'mem-1';
const VIEWER = 'user-1';
const node = (i: number) => ({
  id: `n${i}`, loc: `a:n${i}`, name: `Node ${i}`, description: null, nodeType: 'info', tags: [], memoryId: MEM,
  memory: { id: MEM, urn: 'hrn:mem:acme.com:m', name: 'M' },
});
const SCHEMA = {
  objectTypes: {
    competitor: { fields: { stage: { type: 'text' }, funding: { type: 'number' } } },
    vendor: { fields: { region: { type: 'text' } } },
  },
};
const WHERE = { path: ['stage'], eq: 'seed' };
const SORT = { path: ['funding'], field: 'properties', as: 'number', direction: 'desc' };

let reads: URLSearchParams[];
let answer: (p: URLSearchParams) => unknown;

beforeEach(() => {
  reads = [];
  answer = () => ({ rows: [node(1)], hasMore: false });
  vi.stubGlobal('fetch', async (url: string) => {
    const p = new URL(url, 'http://portal.test').searchParams;
    reads.push(p);
    return new Response(JSON.stringify(await answer(p)), { status: 200 });
  });
  window.localStorage.clear();
  window.sessionStorage.clear();
});

const mounted: Array<{ unmount: () => void }> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  vi.unstubAllGlobals();
});

const settle = async () => { for (let i = 0; i < 4; i++) { await wait(5); flushSync(); } };
type M = Mounted<Record<string, unknown>>;
async function mount(viewerId = '', schema: unknown = SCHEMA) {
  const m = mountComponent(LazyNodesBrowser as never, { memoryId: MEM, viewerId, schema } as never) as M;
  mounted.push(m);
  await settle();
  return m;
}
const q = <T extends Element = HTMLElement>(m: M, sel: string) => m.target.querySelector(sel) as T | null;
const text = (m: M, id: string) => q(m, `[data-testid="${id}"]`)?.textContent?.trim() ?? '';
async function set(m: M, sel: string, value: string) {
  const el = q<HTMLInputElement>(m, sel);
  expect(el, `no control ${sel}`).toBeTruthy();
  el!.value = value;
  el!.dispatchEvent(new Event(el!.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  await settle();
}
async function press(m: M, within: string, label: string) {
  const b = [...(q(m, within)?.querySelectorAll('button') ?? [])].find((x) => x.textContent?.trim() === label);
  expect(b, `no button ${label} in ${within}`).toBeTruthy();
  b!.click();
  await settle();
}
const FILTER = '[data-testid="nodes-property-filter"]';
const SORTING = '[data-testid="nodes-property-sort"]';
async function applyRaw(m: M, where: unknown) {
  // A chosen collection opens on the field builder.
  if (!q(m, `${FILTER} textarea`)) await press(m, FILTER, 'Advanced JSON');
  await set(m, `${FILTER} textarea`, typeof where === 'string' ? where : JSON.stringify(where));
  await press(m, FILTER, 'Apply filter');
}
async function applySort(m: M, path: string) {
  await set(m, '[data-testid="property-sort-path"]', path);
  await press(m, SORTING, 'Apply sort');
}
const last = () => reads[reads.length - 1];
const sent = (name: string) => { const v = last().get(name); return v === null ? null : JSON.parse(v); };

const view = (columnFilters: SavedView['columnFilters']): SavedView => ({
  sorting: [], columnFilters, globalFilter: '', columnVisibility: {}, columnOrder: [], columnSizing: {}, pagination: { pageIndex: 0, pageSize: 25 },
});
async function stored(v: SavedView) {
  const key = nodesListKey(VIEWER, MEM);
  const saved = await localStorageViewStore.create(key, 'Stored', v);
  await localStorageViewStore.setActiveId(key, saved.id);
}


const DROPPED = 'nodes-view-dropped';
const refusing = (p: URLSearchParams) => (p.has('where') || p.has('sortProperty') ? { refused: true } : { rows: [node(1)], hasMore: false });
const withQuery = (p: URLSearchParams) => p.has('where') || p.has('sortProperty');
const markerKeys = () => Object.keys(window.sessionStorage).filter((k) => k.startsWith('nodes-tab:refused:'));
async function remount() {
  mounted.pop()!.unmount();
  reads = [];
  return mount(VIEWER);
}

describe('a refused saved-view filter or sort stays dropped (#2910)', () => {
  it('a remount with the view active sends no read with the refused values, and says so', async () => {
    await stored(view([{ id: 'where', value: WHERE }, { id: 'sortProperty', value: SORT }]));
    answer = refusing;
    await mount(VIEWER);
    expect(reads.map(withQuery)).toEqual([true, false]);
    const m = await remount();
    expect(reads).toHaveLength(1);
    expect(reads.some(withQuery)).toBe(false);
    expect(text(m, DROPPED)).toContain('property filter and its sort');
  });

  it('reopening the view from the strip sends no read with the refused values, and says so', async () => {
    await stored(view([{ id: 'where', value: WHERE }]));
    await localStorageViewStore.create(nodesListKey(VIEWER, MEM), 'Plain', view([{ id: 'q', value: 'auth' }]));
    answer = refusing;
    const m = await mount(VIEWER);
    const button = (label: string) => [...m.target.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes(label));
    button('Views & columns')?.click();
    await settle();
    button('Plain')!.click();
    await settle();
    expect(text(m, DROPPED)).toBe('');
    reads = [];
    button('Stored')!.click();
    await settle();
    expect(reads.some(withQuery)).toBe(false);
    expect(text(m, DROPPED)).toContain('property filter, so it was removed');
  });

  it('a refused sort alone is dropped on a remount, and the notice names the sort', async () => {
    await stored(view([{ id: 'sortProperty', value: SORT }]));
    answer = refusing;
    await mount(VIEWER);
    const m = await remount();
    expect(reads.some(withQuery)).toBe(false);
    expect(text(m, DROPPED)).toContain('sort by property, so it was removed');
  });

  it('the notice shows on every load that drops a value, not only the first', async () => {
    await stored(view([{ id: 'where', value: WHERE }]));
    answer = refusing;
    await mount(VIEWER);
    for (let i = 0; i < 2; i++) {
      const m = await remount();
      expect(text(m, DROPPED)).toContain('property filter');
    }
  });

  it('a view the server accepts restores unchanged and is sent, and leaves no marker', async () => {
    await stored(view([{ id: 'where', value: WHERE }, { id: 'sortProperty', value: SORT }]));
    await mount(VIEWER);
    const m = await remount();
    expect(sent('where')).toEqual(WHERE);
    expect(sent('sortProperty')).toEqual(SORT);
    expect(text(m, DROPPED)).toBe('');
    expect(markerKeys()).toEqual([]);
  });

  it('a value typed after the refusal is sent, whatever the marker says', async () => {
    await stored(view([{ id: 'where', value: WHERE }]));
    answer = refusing;
    await mount(VIEWER);
    const m = await remount();
    expect(reads.some(withQuery)).toBe(false);
    answer = () => ({ rows: [node(1)], hasMore: false });
    await applyRaw(m, WHERE);
    expect(sent('where')).toEqual(WHERE);
    expect(text(m, DROPPED)).toBe('');
  });

  it('the marker is scoped to its view: a second real view with the same filter is still tried', async () => {
    await stored(view([{ id: 'where', value: WHERE }]));
    await localStorageViewStore.create(nodesListKey(VIEWER, MEM), 'Twin', view([{ id: 'where', value: WHERE }]));
    answer = refusing;
    const m = await mount(VIEWER);
    expect(markerKeys()).toHaveLength(1);
    const button = (label: string) => [...m.target.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes(label));
    button('Views & columns')?.click();
    await settle();
    reads = [];
    button('Twin')!.click();
    await settle();
    // The second view's own value was never refused for it: it is sent (and refused) once, then dropped.
    expect(reads.map(withQuery)).toEqual([true, false]);
    expect(markerKeys()).toHaveLength(2);
    reads = [];
    button('Stored')!.click();
    await settle();
    expect(reads.some(withQuery)).toBe(false);
  });

  it('a different value applied by hand leaves the marker, so reopening the view still drops the refused one', async () => {
    await stored(view([{ id: 'where', value: WHERE }]));
    answer = refusing;
    await mount(VIEWER);
    const m = await remount();
    answer = () => ({ rows: [node(1)], hasMore: false });
    await applyRaw(m, { path: ['stage'], eq: 'other' });
    expect(sent('where')).toEqual({ path: ['stage'], eq: 'other' });
    const again = await remount();
    expect(reads.some(withQuery)).toBe(false);
    expect(text(again, DROPPED)).toContain('property filter');
  });

  // BLIND delta: the marker goes only once the server accepted the exact value, not when it is entered.
  it('an exact retry the server refuses again, or has not answered, leaves the marker', async () => {
    await stored(view([{ id: 'where', value: WHERE }]));
    answer = refusing;
    await mount(VIEWER);
    const m = await remount();
    await applyRaw(m, WHERE);
    expect(sent('where')).toEqual(WHERE);
    const again = await remount();
    expect(reads.some(withQuery)).toBe(false);
    expect(text(again, DROPPED)).toContain('property filter');
  });

  // LOCAL F2: a refused filter and a sort that is no longer valid go together, and the notice names both.
  // portal#2923 gives each its own cause, so the sort is not said to be refused.
  it('a remembered filter and a malformed sort dropped together name both', async () => {
    await stored(view([{ id: 'where', value: WHERE }, { id: 'sortProperty', value: { path: ['a..b'], field: 'properties', as: 'text', direction: 'asc' } }]));
    answer = refusing;
    await mount(VIEWER);
    const m = await remount();
    expect(reads.some(withQuery)).toBe(false);
    expect(text(m, DROPPED)).toContain('property filter, and its saved sort by property is no longer valid');
  });

  // LOCAL F3: saving the view after the drop leaves the marker inert, and entering the value again sends it.
  it('saving the view after the drop leaves nothing to resend, and the value entered again is sent', async () => {
    await stored(view([{ id: 'where', value: WHERE }, { id: 'q', value: 'auth' }]));
    answer = refusing;
    const m = await mount(VIEWER);
    const button = (label: string) => [...m.target.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === label);
    expect(button('Save')).toBeTruthy();
    button('Save')!.click();
    await settle();
    const again = await remount();
    expect(reads.some(withQuery)).toBe(false);
    expect(text(again, DROPPED)).toBe('');
    answer = () => ({ rows: [node(1)], hasMore: false });
    await applyRaw(again, WHERE);
    expect(sent('where')).toEqual(WHERE);
  });

  // Condition 3: a blocked or empty store degrades to send once, drop, notice.
  it('a sessionStorage that throws degrades to one read, a drop and the notice, never a crash', async () => {
    const throwing = () => { throw new DOMException('blocked', 'SecurityError'); };
    vi.stubGlobal('sessionStorage', { getItem: throwing, setItem: throwing, removeItem: throwing, clear: throwing, key: throwing, length: 0 } as unknown as Storage);
    await stored(view([{ id: 'where', value: WHERE }]));
    answer = refusing;
    const m = await mount(VIEWER);
    expect(reads.map(withQuery)).toEqual([true, false]);
    expect(text(m, DROPPED)).toContain('refused');
    const again = await remount();
    expect(reads.map(withQuery)).toEqual([true, false]);
    expect(text(again, DROPPED)).toContain('refused');
  });
});

// portal#2923: the marker's lifecycle (save, twin views, a pending retry) and the mixed notice.
const KEY = nodesListKey(VIEWER, MEM);
const BAD_SORT = { path: ['a..b'], field: 'properties', as: 'text', direction: 'asc' };
const BAD_WHERE = { nonsense: true };
const FILTER_REFUSED_SORT_INVALID = "The server refused this view's property filter, and its saved sort by property is no longer valid, so both were removed.";
const SORT_REFUSED_FILTER_INVALID = "The server refused this view's sort by property, and its saved property filter is no longer valid, so both were removed.";
const viewButton = (m: M, label: string) => [...m.target.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === label);
async function openStrip(m: M) {
  [...m.target.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('Views & columns'))?.click();
  await settle();
}
async function choose(m: M, label: string) {
  const b = viewButton(m, label);
  expect(b, `no view button ${label}`).toBeTruthy();
  b!.click();
  await settle();
}
const storedRecord = async (name: string) => (await localStorageViewStore.list(KEY)).find((v) => v.name === name)!;
const markerFor = async (name: string) => window.sessionStorage.getItem(`nodes-tab:refused:${KEY}:${(await storedRecord(name)).id}`);
function held() {
  let release!: (v: unknown) => void;
  const promise = new Promise((resolve) => (release = resolve));
  return { promise, release };
}

describe("the refusal marker's lifecycle (#2923)", () => {
  afterEach(() => vi.restoreAllMocks());

  it('an overwrite clears the view marker, so a value written back later is sent', async () => {
    await stored(view([{ id: 'where', value: WHERE }, { id: 'sortProperty', value: SORT }]));
    answer = refusing;
    const m = await mount(VIEWER);
    expect(markerKeys()).toHaveLength(1);
    await choose(m, 'Save');
    expect(markerKeys()).toEqual([]);
    await localStorageViewStore.update(KEY, (await storedRecord('Stored')).id, {
      view: view([{ id: 'where', value: WHERE }, { id: 'sortProperty', value: SORT }]),
    });
    answer = () => ({ rows: [node(1)], hasMore: false });
    await remount();
    expect(sent('where')).toEqual(WHERE);
    expect(sent('sortProperty')).toEqual(SORT);
  });

  it('an overwrite that fails keeps the marker, and a reopen still omits the value', async () => {
    await stored(view([{ id: 'where', value: WHERE }]));
    answer = refusing;
    const m = await mount(VIEWER);
    const update = vi.spyOn(localStorageViewStore, 'update').mockRejectedValue(new Error('quota'));
    await choose(m, 'Save');
    expect(update).toHaveBeenCalled();
    expect(markerKeys()).toHaveLength(1);
    await remount();
    expect(reads.some(withQuery)).toBe(false);
  });

  it('a refusal marks every view applied while the read was in flight', async () => {
    await stored(view([{ id: 'where', value: WHERE }]));
    await localStorageViewStore.create(KEY, 'Twin', view([{ id: 'where', value: WHERE }]));
    await localStorageViewStore.create(KEY, 'Plain', view([{ id: 'q', value: 'auth' }]));
    const pending = held();
    answer = (p) => (p.has('where') ? pending.promise : { rows: [node(1)], hasMore: false });
    const m = await mount(VIEWER);
    await openStrip(m);
    await choose(m, 'Twin');
    expect(reads).toHaveLength(1);
    pending.release({ refused: true });
    await settle();
    expect(await markerFor('Stored')).toContain('seed');
    expect(await markerFor('Twin')).toContain('seed');
    expect(await markerFor('Plain')).toBeNull();
    reads = [];
    await choose(m, 'Stored');
    await choose(m, 'Twin');
    expect(reads.some(withQuery)).toBe(false);
  });

  it('a view whose read was abandoned is not marked by the next refusal, though it holds the same filter', async () => {
    await stored(view([{ id: 'where', value: WHERE }, { id: 'q', value: 'first' }]));
    await localStorageViewStore.create(KEY, 'Other', view([{ id: 'where', value: WHERE }, { id: 'q', value: 'second' }]));
    const pending = held();
    answer = (p) => (p.get('q') === 'first' && p.has('where') ? pending.promise : p.has('where') ? { refused: true } : { rows: [node(1)], hasMore: false });
    const m = await mount(VIEWER);
    await openStrip(m);
    await choose(m, 'Other');
    pending.release({ refused: true });
    await settle();
    expect(await markerFor('Other')).toContain('seed');
    expect(await markerFor('Stored')).toBeNull();
  });

  // BLIND on #3047: the refusal of a read that began before the save must not mark the saved record again.
  it('a refusal arriving after an overwrite marks the other views of that read, not the saved one', async () => {
    // The unknown type is not restored, so each view reads as modified and offers Save while its read is pending.
    const modified = view([{ id: 'where', value: WHERE }, { id: 'types', value: ['bogus'] }]);
    await stored(modified);
    await localStorageViewStore.create(KEY, 'Twin', modified);
    const pending = held();
    answer = (p) => (p.has('where') ? pending.promise : { rows: [node(1)], hasMore: false });
    const m = await mount(VIEWER);
    await openStrip(m);
    await choose(m, 'Twin');
    await choose(m, 'Save');
    expect(reads).toHaveLength(1);
    pending.release({ refused: true });
    await settle();
    expect(await markerFor('Twin')).toBeNull();
    expect(await markerFor('Stored')).toContain('seed');
    answer = refusing;
    await remount();
    expect(reads.map(withQuery)).toEqual([true, false]);
  });

  it('a retry still pending keeps the marker: reopening the view omits the value', async () => {
    await stored(view([{ id: 'where', value: WHERE }]));
    await localStorageViewStore.create(KEY, 'Plain', view([{ id: 'q', value: 'auth' }]));
    answer = refusing;
    await mount(VIEWER);
    const m = await remount();
    const pending = held();
    answer = (p) => (p.has('where') ? pending.promise : { rows: [node(1)], hasMore: false });
    await applyRaw(m, WHERE);
    expect(sent('where')).toEqual(WHERE);
    reads = [];
    await openStrip(m);
    await choose(m, 'Plain');
    await choose(m, 'Stored');
    expect(reads.length).toBeGreaterThan(0);
    expect(reads.some(withQuery)).toBe(false);
    pending.release({ rows: [], hasMore: false });
  });
});

describe('the notice gives each removed part its own cause (#2923)', () => {
  it.each([
    ['filter', [{ id: 'where', value: WHERE }, { id: 'sortProperty', value: BAD_SORT }], FILTER_REFUSED_SORT_INVALID],
    ['sort', [{ id: 'where', value: BAD_WHERE }, { id: 'sortProperty', value: SORT }], SORT_REFUSED_FILTER_INVALID],
  ])('a refused %s with the other part invalid says so on a first load and on a restore', async (_part, filters, expected) => {
    await stored(view(filters));
    answer = refusing;
    const first = await mount(VIEWER);
    expect(text(first, DROPPED)).toBe(expected);
    const again = await remount();
    expect(reads.some(withQuery)).toBe(false);
    expect(text(again, DROPPED)).toBe(expected);
  });

  it('a part refused earlier and another refused now are both named as refused', async () => {
    await stored(view([{ id: 'where', value: WHERE }, { id: 'sortProperty', value: SORT }]));
    const id = (await storedRecord('Stored')).id;
    window.sessionStorage.setItem(`nodes-tab:refused:${KEY}:${id}`, JSON.stringify({ where: JSON.stringify(WHERE) }));
    answer = refusing;
    const m = await mount(VIEWER);
    expect(text(m, DROPPED)).toContain('both its property filter and its sort');
  });

  it('two invalid parts keep the invalid notice', async () => {
    await stored(view([{ id: 'where', value: BAD_WHERE }, { id: 'sortProperty', value: BAD_SORT }]));
    const m = await mount(VIEWER);
    expect(text(m, DROPPED)).toBe("This view's saved property filter or sort is no longer valid, so it was removed.");
  });
});

// portal#3046: an accept clears the marker of every view applied while the read was in flight, not only
// the current one, each only where what it stored is what was sent.
describe('an accepted in-flight read clears its views’ markers (#3046)', () => {
  // A marked view cannot be applied into a read still sending its refused value (the apply drops it and
  // starts a new read), so the twin is the marked view the reader typed the value back into, then left.
  it('every view applied while the accepted read was in flight loses its marker for the value sent', async () => {
    await stored(view([{ id: 'where', value: WHERE }]));
    await localStorageViewStore.create(KEY, 'Twin', view([{ id: 'where', value: WHERE }]));
    await localStorageViewStore.create(KEY, 'Plain', view([{ id: 'q', value: 'auth' }]));
    const id = (await storedRecord('Stored')).id;
    window.sessionStorage.setItem(`nodes-tab:refused:${KEY}:${id}`, JSON.stringify({ where: JSON.stringify(WHERE) }));
    const m = await mount(VIEWER);
    expect(reads.some(withQuery)).toBe(false);
    const pending = held();
    answer = (p) => (p.has('where') ? pending.promise : { rows: [node(1)], hasMore: false });
    await applyRaw(m, WHERE);
    expect(sent('where')).toEqual(WHERE);
    reads = [];
    await openStrip(m);
    await choose(m, 'Twin');
    // The twin holds exactly what is in flight: no new read.
    expect(reads).toHaveLength(0);
    pending.release({ rows: [node(1)], hasMore: false });
    await settle();
    expect(await markerFor('Stored')).toBeNull();
    expect(await markerFor('Twin')).toBeNull();
    await choose(m, 'Plain');
    reads = [];
    await choose(m, 'Stored');
    expect(sent('where')).toEqual(WHERE);
    expect(text(m, DROPPED)).toBe('');
  });

  it('a view applied in flight whose stored value is not the one sent keeps its marker', async () => {
    await stored(view([{ id: 'where', value: WHERE }]));
    await localStorageViewStore.create(KEY, 'Twin', view([{ id: 'where', value: WHERE }]));
    // Both are marked by one refusal, the twin applied while it was in flight (#2923).
    const refusal = held();
    const followUp = held();
    answer = (p) => (p.has('where') ? refusal.promise : reads.length > 1 ? followUp.promise : { rows: [node(1)], hasMore: false });
    const m = await mount(VIEWER);
    await openStrip(m);
    await choose(m, 'Twin');
    refusal.release({ refused: true });
    await settle();
    expect(await markerFor('Stored')).toContain('seed');
    expect(await markerFor('Twin')).toContain('seed');
    // The read that follows the drop sends no filter. Stored, reopened while it is pending, joins it:
    // both views stored the filter, the read did not send it, so the accept leaves both markers.
    expect(last().has('where')).toBe(false);
    const before = reads.length;
    await choose(m, 'Stored');
    expect(reads).toHaveLength(before);
    followUp.release({ rows: [node(1)], hasMore: false });
    await settle();
    expect(await markerFor('Stored')).toContain('seed');
    expect(await markerFor('Twin')).toContain('seed');
  });
});
