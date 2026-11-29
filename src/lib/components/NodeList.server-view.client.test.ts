/**
 * #2713 item 9 — on the Nodes tab, LazyNodesBrowser skips its plain first
 * read on the promise that ViewTabs' init will apply a stored view. When that
 * init settles WITHOUT applying one (an apply that throws, storage that
 * degrades to no views), nothing else ever reads — the list stays empty. The
 * owner needs to hear the outcome so it can restore the plain first read.
 *
 * These pin the outcome callback NodeList forwards from ViewTabs: fired once
 * when the strip's init settles, saying whether a view was applied. They are
 * red until the callback exists.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, wait, type Mounted } from '$lib/test/mountComponent';
import NodeList from './NodeList.svelte';
import { viewRecordsKey } from '$lib/table/localStorageViewStore';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
});

// Same minimal node shape NodeList.footer.client.test.ts renders with.
const nodes = Array.from({ length: 3 }, (_, i) => ({
  id: `n${i}`,
  memoryId: 'm1',
  memory: { id: 'm1', urn: 'micromentor.org::mmdata', name: 'mmdata' },
  nodeType: 'info',
  loc: `node-${i}`,
  name: `Node ${i}`,
  description: null,
  tags: [],
})) as never;

const LIST_KEY = 'nodes-seam-2713';
const view = { sorting: [], columnFilters: [], globalFilter: '', columnVisibility: {}, columnOrder: [], columnSizing: {}, pagination: { pageIndex: 0, pageSize: 25 } };

// A stored default view, so the strip's init has one to apply — seeded through
// the store's own key builders (#2713 item 2).
const seedDefaultView = () => {
  window.localStorage.setItem(viewRecordsKey(LIST_KEY), JSON.stringify([{ id: 'v1', name: 'Mine', isDefault: true, createdAt: 't', updatedAt: 't', view }]));
};

function mountWithServerView(apply: (v: typeof view) => void, onviewinit: (applied: boolean) => void) {
  const m = mountComponent(NodeList as never, {
    nodes,
    memoryUrn: 'micromentor.org::mmdata',
    listKey: LIST_KEY,
    serverView: { get: () => ({ sorting: [], columnFilters: [] }), apply },
    onviewinit,
  } as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  flushSync();
  return m;
}

describe('NodeList reports the saved-view init outcome (#2713 item 9)', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('an init that applied a view reports true', async () => {
    seedDefaultView();
    const applied: unknown[] = [];
    const outcomes: boolean[] = [];
    mountWithServerView((v) => { applied.push(v); }, (a) => outcomes.push(a));
    await wait(20);
    expect(applied).toHaveLength(1);
    expect(outcomes).toEqual([true]);
  });

  it('an init whose apply throws reports false — the owner can restore the plain read', async () => {
    seedDefaultView();
    const outcomes: boolean[] = [];
    const m = mountWithServerView(() => { throw new Error('apply failed'); }, (a) => outcomes.push(a));
    await wait(20);
    expect(outcomes).toEqual([false]);
    // the strip itself survives the failure
    expect(m.target.textContent ?? '').toMatch(/\+ New view/);
  });

  it('an init with no stored view reports false', async () => {
    const applied: unknown[] = [];
    const outcomes: boolean[] = [];
    mountWithServerView((v) => { applied.push(v); }, (a) => outcomes.push(a));
    await wait(20);
    expect(applied).toHaveLength(0);
    expect(outcomes).toEqual([false]);
  });
});
