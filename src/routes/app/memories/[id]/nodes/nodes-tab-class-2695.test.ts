/**
 * portal#2695: the Nodes tab's two doors take the memory's view (Knowledge or Instructions) as `class=`. Instructions
 * names the instruction class on the reads (`nodeTypes: ["system"]`), Knowledge names no type, and a value that names
 * neither view is a client bug answered 400 before any read, never read as the default.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LOC_SEGMENTS_QUERY, MEMORY_SCOPE_QUERY, NODES_PAGE_QUERY, NODES_SEARCH_PAGE_QUERY, NODE_LOCS_QUERY } from '$lib/server/queries';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));

const MEM = 'mem-1';
beforeEach(() => {
  mockRequest.mockReset();
  mockRequest.mockImplementation(async (doc: string) => {
    if (doc === MEMORY_SCOPE_QUERY) return { memory: { id: MEM, urn: 'hrn:mem:acme.com:m' } };
    if (doc === NODES_PAGE_QUERY || doc === NODES_SEARCH_PAGE_QUERY) return { findNodes: { hits: [] } };
    if (doc === LOC_SEGMENTS_QUERY) return { memoryLocSegments: { hasMore: false, endCursor: null, items: [{ segment: 'conversations', hasNode: true, memoryId: MEM }] } };
    if (doc === NODE_LOCS_QUERY) return { findNodes: { hits: [] } };
    throw new Error('unexpected read');
  });
});

async function call(door: 'page' | 'children', search: string) {
  const mod = door === 'page' ? await import('./page/+server') : await import('./children/+server');
  const res = await mod.GET({
    params: { id: MEM },
    locals: { token: 'tok', user: { id: 'u1' } },
    url: new URL(`http://localhost/app/memories/${MEM}/nodes/${door}${search}`),
  } as never);
  return { status: res.status, body: await res.json() };
}
const readsOf = (doc: string) => mockRequest.mock.calls.filter(([d]) => d === doc).map(([, v]) => v as Record<string, unknown>);

describe('table door: class=', () => {
  it('Instructions asks the server for the instruction class, even with nothing else asked', async () => {
    const r = await call('page', '?offset=0&class=instructions');
    expect(r.status).toBe(200);
    const reads = readsOf(NODES_SEARCH_PAGE_QUERY);
    expect(reads).toHaveLength(1);
    expect(reads[0].nodeTypes).toEqual(['system']);
    expect(readsOf(NODES_PAGE_QUERY)).toHaveLength(0);
  });

  it('Instructions ignores a type chip left over from Knowledge: it names the instruction class and nothing else', async () => {
    await call('page', '?offset=0&class=instructions&type=info');
    expect(readsOf(NODES_SEARCH_PAGE_QUERY)[0].nodeTypes).toEqual(['system']);
  });

  it('Knowledge, named or not, is the plain read with no type', async () => {
    for (const q of ['?offset=0', '?offset=0&class=knowledge']) {
      mockRequest.mockClear();
      await call('page', q);
      expect(readsOf(NODES_PAGE_QUERY)).toHaveLength(1);
      expect(readsOf(NODES_SEARCH_PAGE_QUERY)).toHaveLength(0);
    }
  });

  it('Knowledge keeps the type chips', async () => {
    await call('page', '?offset=0&class=knowledge&type=info');
    expect(readsOf(NODES_SEARCH_PAGE_QUERY)[0].nodeTypes).toEqual(['info']);
  });

  it('refuses a view it does not know, or two, before any read', async () => {
    for (const q of ['?offset=0&class=system', '?offset=0&class=knowledge&class=instructions', '?offset=0&class=']) {
      mockRequest.mockClear();
      expect((await call('page', q)).status).toBe(400);
      expect(mockRequest).not.toHaveBeenCalled();
    }
  });
});

describe('tree door: class=', () => {
  it('Instructions names the instruction class on the locs read', async () => {
    await call('children', '?parent=&class=instructions');
    const reads = readsOf(NODE_LOCS_QUERY);
    expect(reads.length).toBeGreaterThan(0);
    expect(reads.every((v) => (v.nodeTypes as string[])?.join() === 'system')).toBe(true);
  });

  it('refuses a view it does not know before any read', async () => {
    expect((await call('children', '?parent=&class=nope')).status).toBe(400);
    expect(mockRequest).not.toHaveBeenCalled();
  });
});
