/**
 * portal#2695: the node page's Children section reads in the memory's view. Instructions names the instruction class
 * (`nodeTypes: ["system"]`), Knowledge names none. The view is the URL's `class=`, else the memory's default (Instructions
 * in a system-class memory, where a builder works). "Show more" carries the same view to its endpoint.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NODE_ANCESTORS_QUERY, NODE_BY_ID_QUERY, NODE_CHILDREN_QUERY, WIKILINK_TARGETS_BATCH_QUERY } from '$lib/server/queries';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));
vi.mock('$lib/server/guards', () => ({ requireNonConsumer: vi.fn().mockResolvedValue(undefined) }));

const MEM = 'mem-1';
const node = {
  id: 'p-pk', memoryId: MEM, memory: { id: MEM, urn: 'hrn:mem:acme.com:m', name: 'm', appId: null },
  loc: 'conversations', name: 'conversations', nodeType: 'system', alias: null, description: null, content: null, abstract: null,
  data: null, properties: null, tags: [], seq: 1, isRunnable: null, createdAt: '', updatedAt: '', outgoingEdges: [], incomingEdges: [],
};

beforeEach(() => {
  mockRequest.mockReset();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  mockRequest.mockImplementation(async (doc: string) => {
    if (doc === NODE_BY_ID_QUERY) return { node };
    if (doc === NODE_ANCESTORS_QUERY || doc === WIKILINK_TARGETS_BATCH_QUERY) return { nodeBatch: { nodes: [], unavailable: [], omitted: [], truncated: false } };
    if (doc === NODE_CHILDREN_QUERY) return { findNodes: { hits: [] } };
    return { memories: { items: [], total: 0 } };
  });
});

async function runLoad(search: string, memoryClass: string) {
  const { load } = await import('./+page.server');
  const data = (await load({
    params: { id: MEM, nodeId: 'p-pk' },
    locals: { token: 'tok' },
    url: new URL(`http://localhost/app/memories/${MEM}/nodes/p-pk${search}`),
    parent: vi.fn().mockResolvedValue({
      graph: { id: MEM, urn: 'hrn:mem:acme.com:m', class: memoryClass }, nodesOff: true, nodesFailed: false, nodesTotal: null,
      isConsumerMode: false, activeOrgId: 'org-1',
    }),
  } as never)) as unknown as { classView: string };
  const read = mockRequest.mock.calls.find(([d]) => d === NODE_CHILDREN_QUERY)![1] as Record<string, unknown>;
  return { data, read };
}

describe('Children section: the view (portal#2695)', () => {
  it('opens on Instructions in a system-class memory and names the instruction class', async () => {
    const { data, read } = await runLoad('', 'system');
    expect(data.classView).toBe('instructions');
    expect(read.nodeTypes).toEqual(['system']);
  });

  it('opens on Knowledge in every other memory and names no type', async () => {
    const { data, read } = await runLoad('', 'knowledge');
    expect(data.classView).toBe('knowledge');
    expect('nodeTypes' in read).toBe(false);
  });

  it('the URL wins over the default, both ways', async () => {
    expect((await runLoad('?class=knowledge', 'system')).read).not.toHaveProperty('nodeTypes');
    mockRequest.mockClear();
    expect((await runLoad('?class=instructions', 'knowledge')).read.nodeTypes).toEqual(['system']);
  });
});

describe('Show more: the view rides along', () => {
  async function get(search: string) {
    const { GET } = await import('./children/+server');
    const res = await GET({
      params: { id: MEM, nodeId: 'p-pk' },
      locals: { token: 'tok' },
      url: new URL(`http://localhost/app/memories/${MEM}/nodes/p-pk/children${search}`),
    } as never);
    return res.status;
  }
  it('Instructions names the instruction class on the next page', async () => {
    expect(await get('?offset=20&class=instructions')).toBe(200);
    expect((mockRequest.mock.calls.find(([d]) => d === NODE_CHILDREN_QUERY)![1] as Record<string, unknown>).nodeTypes).toEqual(['system']);
  });
  it('a view that names neither is refused before any read', async () => {
    expect(await get('?offset=20&class=system')).toBe(400);
    expect(mockRequest).not.toHaveBeenCalled();
  });
});
