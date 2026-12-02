/**
 * portal#2695: the Nodes tab reads in the view it is given. Instructions asks both doors for the instruction class and
 * offers no node-type chips (the class is the type); Knowledge asks as it always did and keeps the chips.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, wait, type Mounted } from '$lib/test/mountComponent';
import LazyNodesBrowser from './LazyNodesBrowser.svelte';

const MEM = 'mem-1';
const row = { id: 'n1', loc: 'conversations', name: 'conversations', description: null, nodeType: 'system', tags: [], memoryId: MEM, memory: { id: MEM, urn: 'hrn:mem:acme.com:m', name: 'M' }, hasNode: true };
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn(async () => new Response(JSON.stringify({ rows: [row], hasMore: false, endCursor: null }), { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
  try { window.localStorage.clear(); } catch { /* ignore */ }
});
const mounted: Array<{ unmount: () => void }> = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); vi.unstubAllGlobals(); });

async function mount(props: Record<string, unknown>) {
  const m = mountComponent(LazyNodesBrowser as never, { memoryId: MEM, ...props } as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await wait(5); flushSync();
  return m;
}
const urls = () => fetchMock.mock.calls.map((c) => String(c[0]));

describe('LazyNodesBrowser: the view (portal#2695)', () => {
  it('Instructions: the table is asked for the instruction class and the node-type chips are not offered', async () => {
    const m = await mount({ view: 'instructions' });
    expect(urls()).toEqual([`/app/memories/${MEM}/nodes/page?offset=0&class=instructions`]);
    expect(m.target.querySelector('[data-testid="nodes-filters"]')).not.toBeNull();
    expect(m.target.querySelector('[data-testid="nodes-type-info"]')).toBeNull();
  });

  it('Instructions: the tree is asked for the instruction class', async () => {
    window.localStorage.setItem('hadron:memoryBrowser:nodesPane', 'tree');
    await mount({ view: 'instructions' });
    expect(urls()).toEqual([`/app/memories/${MEM}/nodes/children?parent=&class=instructions`]);
  });

  it('Knowledge: the reads and the chips are what they were', async () => {
    const m = await mount({ view: 'knowledge' });
    expect(urls()).toEqual([`/app/memories/${MEM}/nodes/page?offset=0`]);
    expect(m.target.querySelector('[data-testid="nodes-type-info"]')).not.toBeNull();
  });

  it('with no view given it is Knowledge', async () => {
    await mount({});
    expect(urls()).toEqual([`/app/memories/${MEM}/nodes/page?offset=0`]);
  });
});
