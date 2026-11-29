import { describe, expect, it, vi } from 'vitest';
import { refreshedNodeLoc } from './refresh-node-loc';
const page = (rows: Array<{id: string; loc: string}>, hasMore = false, endCursor: string | null = hasMore ? 'c1' : null, nodeConsumed = rows.length) => new Response(JSON.stringify({ rows, hasMore, endCursor, nodeConsumed }));
describe('#1902 refreshed loc suggestion', () => {
  it('reads all sibling pages, preserves the saved parent and excludes the current node', async () => {
    const rows = [{ id: 'self', loc: 'p:foo' }, { id: 'one', loc: 'p:new-name' }, ...Array.from({ length: 18 }, (_, i) => ({id: `other${i}`, loc: `p:other${i}`}))];
    const fetcher = vi.fn().mockResolvedValueOnce(page(rows, true)).mockResolvedValueOnce(page([{ id: 'two', loc: 'p:new-name-2' }]));
    expect(await refreshedNodeLoc('memory id', 'self', 'p:foo', 'New_Name!', new AbortController().signal, fetcher)).toBe('p:new-name-3');
    expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual([
      '/app/memories/memory%20id/nodes/children?parent=p&nodeOffset=0',
      '/app/memories/memory%20id/nodes/children?parent=p&nodeOffset=20&after=c1',
    ]);
    expect(fetcher.mock.calls[0][1]).toMatchObject({ cache: 'no-store', signal: expect.any(AbortSignal) });
  });
  it('advances nodeOffset by the page\'s nodeConsumed, not by its row count (node-less rows are not node reads)', async () => {
    const rows = Array.from({ length: 20 }, (_, i) => ({ id: `r${i}`, loc: `p:r${i}` }));
    const fetcher = vi.fn()
      .mockResolvedValueOnce(page(rows, true, 'c1', 13))
      .mockResolvedValueOnce(page(rows.slice(0, 5), true, 'c2', 4))
      .mockResolvedValueOnce(page([{ id: 'z', loc: 'p:z' }]));
    await refreshedNodeLoc('m', 'self', 'p:foo', 'Bar', new AbortController().signal, fetcher);
    expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual([
      '/app/memories/m/nodes/children?parent=p&nodeOffset=0',
      '/app/memories/m/nodes/children?parent=p&nodeOffset=13&after=c1',
      '/app/memories/m/nodes/children?parent=p&nodeOffset=17&after=c2',
    ]);
  });
  it('does not count the node itself as a collision', async () => {
    const fetcher = vi.fn().mockResolvedValue(page([{id: 'self', loc: 'p:foo'}]));
    expect(await refreshedNodeLoc('m', 'self', 'p:foo', 'FOO', new AbortController().signal, fetcher)).toBe('p:foo');
  });
  it('supports root-level and empty-slug fallback', async () => {
    const fetcher = vi.fn().mockResolvedValue(page([{id: 'taken', loc: 'untitled'}]));
    expect(await refreshedNodeLoc('m', 'self', 'old', '!!!', new AbortController().signal, fetcher)).toBe('untitled-2');
  });
  it.each([
    () => new Response('{}', {status:500}),
    () => new Response(JSON.stringify({failed:true})),
    () => page([],true), // malformed no-progress page, deliberately not a legal server page
    () => page([{id:'wrong-parent',loc:'other:foo'}]),
    () => new Response('not json'),
  ])('refuses an incomplete/unusable read rather than inventing availability (%#)', async response => {
    const fetcher = vi.fn().mockResolvedValue(response());
    await expect(refreshedNodeLoc('m','self','p:old','Foo',new AbortController().signal,fetcher)).rejects.toThrow();
  });
  it('rejects no progress at that guard, using fresh Responses on every call (#1988)', async () => {
    // The second fresh, valid response bounds the mutant: without the guard it
    // returns a suggestion, rather than failing because a Response was consumed.
    const fetcher = vi.fn()
      .mockImplementationOnce(async () => page([], true))
      .mockImplementation(async () => page([]));
    await expect(refreshedNodeLoc('m', 'self', 'p:old', 'Foo', new AbortController().signal, fetcher))
      .rejects.toThrow('Sibling read made no progress');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('rejects failed=true even with otherwise valid rows and hasMore (#1988)', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ rows: [], hasMore: false, failed: true })));
    await expect(refreshedNodeLoc('m', 'self', 'p:old', 'Foo', new AbortController().signal, fetcher))
      .rejects.toThrow('Invalid sibling page');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it.each([undefined, null, 0, 'false'])('rejects non-boolean hasMore=%s independently (#1988)', async (hasMore) => {
    const fetcher = vi.fn()
      .mockImplementationOnce(async () => new Response(JSON.stringify({ rows: [], hasMore })))
      .mockImplementation(async () => page([]));
    await expect(refreshedNodeLoc('m', 'self', 'p:old', 'Foo', new AbortController().signal, fetcher))
      .rejects.toThrow('Invalid sibling page');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('refuses the exhausted collision fallback rather than returning an occupied loc (#1988)', async () => {
    const rows = Array.from({ length: 10_000 }, (_, i) => ({
      id: `sibling-${i}`, loc: i === 0 ? 'p:foo' : `p:foo-${i + 1}`,
    }));
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const q = new URL(String(input), 'http://localhost').searchParams;
      expect(q.has('offset')).toBe(false); // the door ignores offset (portal#2685)
      const offset = Number(q.get('after') ?? 0);
      const more = offset + 20 < rows.length;
      return page(rows.slice(offset, offset + 20), more, more ? String(offset + 20) : null);
    });
    await expect(refreshedNodeLoc('m', 'self', 'p:old', 'Foo', new AbortController().signal, fetcher))
      .rejects.toThrow('No available suggestion');
    expect(fetcher).toHaveBeenCalledTimes(500);
  });

  it('does not read after cancellation', async () => {
    const controller=new AbortController();controller.abort();const fetcher=vi.fn();
    await expect(refreshedNodeLoc('m','self','p:old','Foo',controller.signal,fetcher)).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
  });
});
