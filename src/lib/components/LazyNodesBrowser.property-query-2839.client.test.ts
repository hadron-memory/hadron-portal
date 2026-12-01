/**
 * portal#2839: a property filter and a sort by property on the memory Nodes tab, run by the server
 * through the nodes/page door, saved and restored with a saved view. A stored value that fails the
 * door's checks, or that the server refuses, is dropped with a visible notice and never resent.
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
    return new Response(JSON.stringify(answer(p)), { status: 200 });
  });
  window.localStorage.clear();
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

describe('Nodes tab property filter and sort (#2839)', () => {
  it('applies a filter on the server and clears it again', async () => {
    const m = await mount();
    await applyRaw(m, WHERE);
    expect(sent('where')).toEqual(WHERE);
    await press(m, FILTER, 'Clear filter');
    expect(last().has('where')).toBe(false);
  });

  it('a filter over the door caps is said and never sent', async () => {
    const m = await mount();
    const before = reads.length;
    await applyRaw(m, { path: ['a'], eq: 'x'.repeat(5000) });
    expect(reads).toHaveLength(before);
    expect(text(m, 'nodes-property-filter')).toContain('4096 bytes');
  });

  it('applies a property sort with the declared type, and the plain sort replaces it', async () => {
    const m = await mount();
    await set(m, '[data-testid="nodes-object-type"]', 'competitor');
    await applySort(m, 'funding');
    expect(sent('sortProperty')).toEqual({ ...SORT, direction: 'asc' });
    expect(q<HTMLSelectElement>(m, '[data-testid="nodes-sort"]')!.value).toBe('property');
    await set(m, '[data-testid="nodes-sort"]', 'loc');
    expect(last().has('sortProperty')).toBe(false);
    expect(last().get('sort')).toBe('loc');
    expect(q<HTMLInputElement>(m, '[data-testid="property-sort-path"]')!.value).toBe('');
  });

  it('a malformed sort path is said and never sent', async () => {
    const m = await mount();
    const before = reads.length;
    await applySort(m, 'a..b');
    expect(reads).toHaveLength(before);
    expect(text(m, 'property-sort-refused')).not.toBe('');
  });

  it('changing the object type by hand removes the filter and says so', async () => {
    const m = await mount();
    await set(m, '[data-testid="nodes-object-type"]', 'competitor');
    await applyRaw(m, WHERE);
    await set(m, '[data-testid="nodes-object-type"]', 'vendor');
    expect(last().has('where')).toBe(false);
    expect(text(m, 'nodes-property-filter-status')).toContain('object type changed');
  });

  it('Clear removes both and empties their editors', async () => {
    const m = await mount();
    await applyRaw(m, WHERE);
    await applySort(m, 'funding');
    (q(m, '[data-testid="nodes-search-clear"]') as HTMLButtonElement).click();
    await settle();
    expect(last().has('where') || last().has('sortProperty')).toBe(false);
    expect(q<HTMLInputElement>(m, '[data-testid="property-sort-path"]')!.value).toBe('');
  });

  it('save then reload restores the object type, filter and sort (acceptance 1)', async () => {
    await stored(view([{ id: 'objectType', value: 'competitor' }, { id: 'where', value: WHERE }, { id: 'sortProperty', value: SORT }]));
    const m = await mount(VIEWER);
    expect(reads).toHaveLength(1);
    expect(last().get('objectType')).toBe('competitor');
    expect(sent('where')).toEqual(WHERE);
    expect(sent('sortProperty')).toEqual(SORT);
    expect(q<HTMLSelectElement>(m, '[data-testid="property-filter-field"]')!.value).toBe('stage');
    expect(q<HTMLInputElement>(m, '[data-testid="property-sort-path"]')!.value).toBe('funding');
    expect(text(m, 'nodes-view-dropped')).toBe('');
  });

  it('an invalid stored filter is dropped with a notice and never sent (acceptance 3)', async () => {
    await stored(view([{ id: 'q', value: 'auth' }, { id: 'where', value: { path: ['a'] } }]));
    const m = await mount(VIEWER);
    expect(reads.every((p) => !p.has('where'))).toBe(true);
    expect(last().get('q')).toBe('auth');
    expect(text(m, 'nodes-view-dropped')).not.toBe('');
  });

  it('a stored filter the server refuses is dropped with a notice, read once without it, never resent', async () => {
    await stored(view([{ id: 'q', value: 'auth' }, { id: 'where', value: WHERE }, { id: 'sortProperty', value: SORT }]));
    answer = (p) => (p.has('where') ? { refused: true } : { rows: [node(1)], hasMore: false });
    const m = await mount(VIEWER);
    expect(reads.map((p) => p.has('where'))).toEqual([true, false]);
    expect(last().has('sortProperty')).toBe(false);
    expect(last().get('q')).toBe('auth');
    expect(text(m, 'nodes-view-dropped')).toContain('refused');
    expect(m.target.textContent).toContain('Node 1');
  });

  it('a typed filter the server refuses is said, kept for editing, with nothing to retry', async () => {
    const m = await mount();
    answer = (p) => (p.has('where') ? { refused: true } : { rows: [node(1)], hasMore: false });
    const before = reads.length;
    await applyRaw(m, WHERE);
    expect(reads).toHaveLength(before + 1);
    expect(text(m, 'nodes-query-refused')).not.toBe('');
    expect(text(m, 'nodes-table-failed')).toBe('');
    expect(JSON.parse(q<HTMLTextAreaElement>(m, `${FILTER} textarea`)!.value)).toEqual(WHERE);
  });

  it('a left-out encrypted memory shows that notice, not "no results" (hrn:node:hadronmemory.com:specs:cor:sec:040:05)', async () => {
    const m = await mount();
    answer = () => ({ rows: [], hasMore: false, encryptedLeftOut: true });
    await applyRaw(m, { field: 'data', path: ['a'], eq: 'b' });
    expect(text(m, 'nodes-encrypted-left-out')).toContain('encrypted');
    expect(text(m, 'nodes-tab-none')).toBe('');
    expect(text(m, 'table-partial')).not.toContain('Filtered the whole memory');
    answer = () => ({ rows: [], hasMore: false });
    await press(m, FILTER, 'Clear filter');
    expect(text(m, 'nodes-encrypted-left-out')).toBe('');
  });

  it('the left-out notice does not outlive its answer, even when the next read fails', async () => {
    const m = await mount();
    answer = () => ({ rows: [], hasMore: false, encryptedLeftOut: true });
    await applyRaw(m, { field: 'data', path: ['a'], eq: 'b' });
    answer = () => ({ failed: true });
    await press(m, FILTER, 'Clear filter');
    expect(text(m, 'nodes-encrypted-left-out')).toBe('');
  });

  it('Clear also drops drafts that were never applied', async () => {
    const m = await mount();
    await applyRaw(m, WHERE);
    await set(m, `${FILTER} textarea`, '{');
    await set(m, '[data-testid="property-sort-path"]', 'half');
    (q(m, '[data-testid="nodes-search-clear"]') as HTMLButtonElement).click();
    await settle();
    expect(q<HTMLTextAreaElement>(m, `${FILTER} textarea`)!.value).toBe('');
    expect(q<HTMLInputElement>(m, '[data-testid="property-sort-path"]')!.value).toBe('');
  });

  // Gate-holder ruling on condition 5: both go, in one notice, and neither is tried alone.
  it('a refused view with a pattern too loses both, and the pattern is then judged on its own', async () => {
    await stored(view([{ id: 'q', value: '(' }, { id: 'regex', value: true }, { id: 'where', value: WHERE }, { id: 'sortProperty', value: SORT }]));
    answer = (p) => (p.has('where') || p.has('sortProperty') ? { refused: true } : { invalid: true });
    const m = await mount(VIEWER);
    expect(reads.map((p) => [p.has('where'), p.has('sortProperty')])).toEqual([[true, true], [false, false]]);
    expect(text(m, 'nodes-view-dropped')).toContain('property filter and its sort');
    expect(text(m, 'nodes-regex-invalid')).not.toBe('');
  });

  for (const [what, filters, said] of [
    ['both', [{ id: 'where', value: WHERE }, { id: 'sortProperty', value: SORT }], 'property filter and its sort'],
    ['the filter', [{ id: 'where', value: WHERE }], 'property filter, so it was removed'],
    ['the sort', [{ id: 'sortProperty', value: SORT }], 'sort by property, so it was removed'],
  ] as const) {
    it(`the notice names what a refused view lost: ${what}`, async () => {
      await stored(view([...filters]));
      answer = (p) => (p.has('where') || p.has('sortProperty') ? { refused: true } : { rows: [node(1)], hasMore: false });
      const m = await mount(VIEWER);
      expect(reads).toHaveLength(2);
      expect(text(m, 'nodes-view-dropped')).toContain(said);
    });
  }

  it('a pattern typed after the view was accepted does not cost it its filter', async () => {
    await stored(view([{ id: 'where', value: WHERE }]));
    const m = await mount(VIEWER);
    answer = () => ({ refused: true });
    (q(m, '[data-testid="nodes-regex"]') as HTMLInputElement).click();
    await set(m, '[data-testid="nodes-search"]', '(');
    q(m, '[data-testid="nodes-search"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await settle();
    expect(sent('where')).toEqual(WHERE);
    expect(text(m, 'nodes-query-refused')).toContain('the pattern');
    expect(text(m, 'nodes-view-dropped')).toBe('');
  });

  // LOCAL F1: the reader may be typing while the view's own read is still out.
  it('drafts typed while a view read is pending survive its refusal', async () => {
    await stored(view([{ id: 'where', value: WHERE }, { id: 'sortProperty', value: SORT }]));
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const base = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: string) => {
      const res = await base(url);
      if (new URL(url, 'http://portal.test').searchParams.has('where')) await held;
      return res;
    });
    answer = (p) => (p.has('where') ? { refused: true } : { rows: [node(1)], hasMore: false });
    const m = await mount(VIEWER);
    await press(m, FILTER, 'Advanced JSON');
    await set(m, `${FILTER} textarea`, '{"path":["stage"],"eq":"draft"}');
    await set(m, '[data-testid="property-sort-path"]', 'draftpath');
    release();
    await settle();
    expect(text(m, 'nodes-view-dropped')).toContain('refused');
    expect(q<HTMLTextAreaElement>(m, `${FILTER} textarea`)!.value).toContain('draft');
    expect(q<HTMLInputElement>(m, '[data-testid="property-sort-path"]')!.value).toBe('draftpath');
  });

  it('a refused view with no drafts empties both editors', async () => {
    await stored(view([{ id: 'where', value: WHERE }, { id: 'sortProperty', value: SORT }]));
    answer = (p) => (p.has('where') ? { refused: true } : { rows: [node(1)], hasMore: false });
    const m = await mount(VIEWER);
    expect(q<HTMLInputElement>(m, '[data-testid="property-sort-path"]')!.value).toBe('');
    expect(q<HTMLTextAreaElement>(m, `${FILTER} textarea`)?.value ?? '').toBe('');
  });

  // BLIND F3: a field declared with different types has no type to infer.
  for (const [order, types] of [['number first', ['number', 'text']], ['text first', ['text', 'number']]] as const) {
    it(`a field typed differently across object types asks for the comparison type (${order})`, async () => {
      const m = await mount('', { objectTypes: { a: { fields: { rank: { type: types[0] } } }, b: { fields: { rank: { type: types[1] } } } } });
      const before = reads.length;
      await applySort(m, 'rank');
      expect(reads).toHaveLength(before);
      expect(text(m, 'property-sort-refused')).toContain('Choose how to compare');
      await set(m, '[data-testid="property-sort-as"]', 'number');
      await press(m, SORTING, 'Apply sort');
      expect(sent('sortProperty').as).toBe('number');
    });
  }

  it('declarations that agree give the type', async () => {
    const m = await mount('', { objectTypes: { a: { fields: { rank: { type: 'number' } } }, b: { fields: { rank: { type: 'number' } } } } });
    await applySort(m, 'rank');
    expect(sent('sortProperty').as).toBe('number');
  });

  // BLIND F4: through the views strip itself, not a seeded record.
  it('a view saved from the strip restores the filter and sort after a remount', async () => {
    vi.spyOn(window, 'prompt').mockReturnValue('Mine');
    const first = await mount(VIEWER);
    await applyRaw(first, WHERE);
    await applySort(first, 'funding');
    const button = (label: string) => [...first.target.querySelectorAll('button')].find((b) => b.textContent?.trim().includes(label));
    button('Views & columns')?.click();
    await settle();
    expect(button('New view')).toBeTruthy();
    button('New view')!.click();
    await settle();
    mounted.pop()!.unmount();
    reads = [];
    await mount(VIEWER);
    expect(sent('where')).toEqual(WHERE);
    expect(sent('sortProperty').path).toEqual(['funding']);
  });

  // BLIND F2: each criterion keeps its own origin.
  it('a filter typed while the view read is pending is kept when the untouched saved sort is refused', async () => {
    await stored(view([{ id: 'sortProperty', value: SORT }]));
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const base = globalThis.fetch;
    let first = true;
    vi.stubGlobal('fetch', async (url: string) => {
      const res = await base(url);
      if (first) { first = false; await held; }
      return res;
    });
    answer = (p) => (p.has('sortProperty') ? { refused: true } : { rows: [node(1)], hasMore: false });
    const m = await mount(VIEWER);
    await applyRaw(m, WHERE);
    release();
    await settle();
    expect(last().has('sortProperty')).toBe(false);
    expect(sent('where')).toEqual(WHERE);
    expect(text(m, 'nodes-view-dropped')).toContain('refused');
    expect(text(m, 'nodes-query-refused')).toBe('');
  });

  it('a saved sort the server already accepted is kept when a filter typed afterwards is refused', async () => {
    await stored(view([{ id: 'sortProperty', value: SORT }]));
    const m = await mount(VIEWER);
    answer = (p) => (p.has('where') ? { refused: true } : { rows: [node(1)], hasMore: false });
    const before = reads.length;
    await applyRaw(m, WHERE);
    expect(reads).toHaveLength(before + 1);
    expect(text(m, 'nodes-query-refused')).not.toBe('');
    expect(text(m, 'nodes-view-dropped')).toBe('');
    expect(q<HTMLInputElement>(m, '[data-testid="property-sort-path"]')!.value).toBe('funding');
  });

  it('a saved view the server accepted and later refuses is still dropped', async () => {
    await stored(view([{ id: 'where', value: WHERE }]));
    answer = () => ({ rows: [node(1)], hasMore: true });
    const m = await mount(VIEWER);
    answer = (p) => (p.has('where') ? { refused: true } : { rows: [node(1)], hasMore: false });
    const more = [...m.target.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Load more nodes')!;
    more.click();
    await settle();
    expect(last().has('where')).toBe(false);
    expect(text(m, 'nodes-view-dropped')).toContain('refused');
  });

  // BLIND delta F5: the comparison type follows the column, too.
  it('changing where the value is stored re-reads the declared type', async () => {
    const m = await mount('', { objectTypes: { a: { fields: { rank: { type: 'number' } } }, b: { fields: { rank: { type: 'text' } } } } });
    const as = () => q<HTMLSelectElement>(m, '[data-testid="property-sort-as"]')!.value;
    await set(m, '[data-testid="property-sort-field"]', 'data');
    await set(m, '[data-testid="property-sort-path"]', 'rank');
    expect(as()).toBe('text');
    await set(m, '[data-testid="property-sort-field"]', 'properties');
    expect(as()).toBe('');
    await set(m, '[data-testid="property-sort-field"]', 'data');
    expect(as()).toBe('text');
  });

  it('null is not a filter: it cannot be applied', async () => {
    const m = await mount();
    const before = reads.length;
    await set(m, `${FILTER} textarea`, 'null');
    const apply = [...q(m, FILTER)!.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Apply filter')!;
    expect(apply.disabled).toBe(true);
    expect(reads).toHaveLength(before);
  });

  // BLIND delta at 00733518: an answered search in between must not make the view's own read look new.
  it('going back to an answered read that is now refused still drops the view values', async () => {
    await stored(view([{ id: 'where', value: WHERE }, { id: 'sortProperty', value: SORT }]));
    const m = await mount(VIEWER);
    const mine = async () => { (q(m, '[data-testid="nodes-mine"]') as HTMLInputElement).click(); await settle(); };
    await mine();
    answer = (p) => (p.has('where') ? { refused: true } : { rows: [node(1)], hasMore: false });
    await mine();
    expect(last().has('where') || last().has('sortProperty')).toBe(false);
    expect(text(m, 'nodes-view-dropped')).toContain('property filter and its sort');
    expect(text(m, 'nodes-query-refused')).toBe('');
  });

  // LOCAL delta at 00733518: switching to an identical view sends no read, so nothing is unanswered.
  it('switching to an identical view does not make accepted values suspects', async () => {
    await stored(view([{ id: 'where', value: WHERE }]));
    await localStorageViewStore.create(nodesListKey(VIEWER, MEM), 'Twin', view([{ id: 'where', value: WHERE }]));
    const m = await mount(VIEWER);
    const button = (label: string) => [...m.target.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes(label));
    button('Views & columns')?.click();
    await settle();
    const before = reads.length;
    expect(button('Twin')).toBeTruthy();
    button('Twin')!.click();
    await settle();
    expect(reads).toHaveLength(before);
    answer = () => ({ refused: true });
    (q(m, '[data-testid="nodes-regex"]') as HTMLInputElement).click();
    await set(m, '[data-testid="nodes-search"]', '(');
    q(m, '[data-testid="nodes-search"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await settle();
    expect(sent('where')).toEqual(WHERE);
    expect(text(m, 'nodes-view-dropped')).toBe('');
    expect(text(m, 'nodes-query-refused')).toContain('the pattern');
  });
});
