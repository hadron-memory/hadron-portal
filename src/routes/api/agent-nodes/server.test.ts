/**
 * portal#3064: the Agent page no longer drains every node of every memory in its loader. The Nodes tab and Chatbot
 * Control read through this route when the tab is first opened.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parse, visit, type FieldNode } from 'graphql';
import { AGENT_NODES_QUERY, AGENT_NODES_SCOPE_QUERY, AGENT_SYSTEM_NODES_QUERY, AGENT_SYSTEM_NODE_BODY_QUERY, GRAPH_NODES_QUERY } from '$lib/server/queries';

const mockRequest = vi.fn();
const tokensSeen: Array<string | null | undefined> = [];
vi.mock('$lib/server/api', () => ({
  gqlClient: (token?: string | null) => {
    tokensSeen.push(token);
    return { request: mockRequest };
  },
}));

beforeEach(() => {
  mockRequest.mockReset();
  tokensSeen.length = 0;
});

const memA = { id: 'mem-a', urn: 'hrn:mem:x:a', name: 'A', organizationId: 'org', visibility: 'PRIVATE' };
const memB = { id: 'mem-b', urn: 'hrn:mem:x:b', name: 'B', organizationId: 'org', visibility: 'PRIVATE' };

function scope(over: Record<string, unknown> = {}) {
  return { agent: { id: 'ag', systemMemoryId: null, memoryItems: [{ memory: memA }, { memory: memB }], ...over } };
}
const node = (id: string, memoryId: string, loc: string) => ({ id, memoryId, loc, name: loc, tags: [], seq: 0, nodeType: 'note', description: null, isRunnable: false, outgoingEdges: [] });
const hits = (...ns: ReturnType<typeof node>[]) => ({ findNodes: { hits: ns.map((n) => ({ node: n })), total: null } });

async function get(qs: string, token: string | null = 'tok-caller') {
  const { GET } = await import('./+server');
  return GET({ url: new URL(`http://localhost/api/agent-nodes${qs}`), locals: { token } } as never);
}

/** The fields selected directly under `node { … }` of the findNodes hits. */
function nodeSelection(doc: string): string[] {
  const names: string[] = [];
  visit(parse(doc), {
    Field(f: FieldNode) {
      if (f.name.value !== 'node' || !f.selectionSet) return;
      for (const s of f.selectionSet.selections) if (s.kind === 'Field') names.push(s.name.value);
      return false;
    },
  });
  return names.sort();
}

describe('the slim Nodes-tab read', () => {
  // The contract table on the issue: each tab's read selects exactly the fields it shows.
  it('selects exactly the fields the Nodes tab reads, and no body field', () => {
    expect(nodeSelection(AGENT_NODES_QUERY)).toEqual(
      ['description', 'id', 'isRunnable', 'loc', 'memoryId', 'name', 'nodeType', 'outgoingEdges', 'seq', 'tags'].sort(),
    );
    for (const body of ['content', 'abstract', 'data', 'tokens']) expect(AGENT_NODES_QUERY).not.toMatch(new RegExp(`\\b${body}\\b`));
  });

  it('keeps the edge endpoints the graph view draws from', () => {
    expect(AGENT_NODES_QUERY).toMatch(/outgoingEdges\s*\{\s*id\s+name\s+loc\s+isRunnable\s+target\s*\{\s*id loc name description tags memory \{ id urn \}/);
  });
});

describe('GET /api/agent-nodes', () => {
  it('refuses without a session and on a malformed request, before any read', async () => {
    expect((await get('?agent=ag', null)).status).toBe(401);
    expect((await get('')).status).toBe(400);
    expect((await get('?agent=ag&scope=everything')).status).toBe(400);
    expect((await get('?agent=ag&cursor=banana')).status).toBe(400);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('reads as the signed-in caller, never a held credential', async () => {
    mockRequest.mockResolvedValueOnce(scope()).mockResolvedValue(hits());
    await get('?agent=ag');
    expect(tokensSeen.length).toBeGreaterThan(0);
    expect(new Set(tokensSeen)).toEqual(new Set(['tok-caller']));
  });

  it('answers 404 for an agent the caller cannot read, not an empty list', async () => {
    mockRequest.mockResolvedValueOnce({ agent: null });
    const res = await get('?agent=ag');
    expect(res.status).toBe(404);
    expect(await res.json()).not.toHaveProperty('nodes');
  });

  it('returns the rows the loader used to: the slim node with its memory from the agent\'s memory items', async () => {
    mockRequest.mockResolvedValueOnce(scope()).mockResolvedValueOnce(hits(node('n1', 'mem-a', 'a:one'))).mockResolvedValueOnce(hits());
    mockRequest.mockResolvedValueOnce(hits(node('n2', 'mem-b', 'b:one'))).mockResolvedValue(hits());
    const body = await (await get('?agent=ag')).json();
    expect(body.nodes.map((n: { id: string; memory: unknown }) => [n.id, n.memory])).toEqual([['n1', memA], ['n2', memB]]);
    expect(mockRequest.mock.calls[0][0]).toBe(AGENT_NODES_SCOPE_QUERY);
    expect(mockRequest.mock.calls[1][0]).toBe(AGENT_NODES_QUERY);
    expect(mockRequest.mock.calls.some((c) => c[0] === GRAPH_NODES_QUERY)).toBe(false);
  });

  it('browses the system memory with the rest even when it is not one of the agent\'s memory items', async () => {
    mockRequest.mockResolvedValueOnce(scope({ systemMemoryId: 'mem-sys' })).mockResolvedValue(hits());
    await get('?agent=ag');
    expect(mockRequest.mock.calls.slice(1).map((c) => c[1].memoryIds[0])).toEqual(['mem-a', 'mem-b', 'mem-sys']);
  });

  it('pages one memory at a time and hands back a cursor while a page came back full', async () => {
    mockRequest.mockResolvedValueOnce(scope()).mockResolvedValueOnce(hits(node('n1', 'mem-a', 'a:1'), node('n2', 'mem-a', 'a:2')));
    const res = await get('?agent=ag&limit=2');
    const body = await res.json();
    expect(body.nodes).toHaveLength(2);
    expect(mockRequest.mock.calls[1][1]).toMatchObject({ memoryIds: ['mem-a'], limit: 2, offset: 0 });
    expect(typeof body.nextCursor).toBe('string');
    mockRequest.mockResolvedValueOnce(scope()).mockResolvedValueOnce(hits()).mockResolvedValueOnce(hits(node('n3', 'mem-b', 'b:1'))).mockResolvedValue(hits());
    const next = await (await get(`?agent=ag&limit=2&cursor=${encodeURIComponent(body.nextCursor)}`)).json();
    expect(mockRequest.mock.calls[3][1]).toMatchObject({ memoryIds: ['mem-a'], offset: 2 });
    expect(next.nodes.map((n: { id: string }) => n.id)).toEqual(['n3']);
  });

  it('ends with no cursor once every memory answered an empty page', async () => {
    mockRequest.mockResolvedValueOnce(scope()).mockResolvedValue(hits());
    const body = await (await get('?agent=ag')).json();
    expect(body).toMatchObject({ nodes: [], nextCursor: null });
  });

  it('reports the total only when the server gave one for every memory', async () => {
    const withTotal = (n: number, ...ns: ReturnType<typeof node>[]) => ({ findNodes: { hits: ns.map((x) => ({ node: x })), total: n } });
    // A memory whose total is known and reached is not asked again: no empty trailing read, no phantom cursor.
    mockRequest.mockResolvedValueOnce(scope()).mockResolvedValueOnce(withTotal(1, node('n1', 'mem-a', 'a:1'))).mockResolvedValueOnce(withTotal(1, node('n2', 'mem-b', 'b:1')));
    const body = await (await get('?agent=ag&limit=10')).json();
    expect(body).toMatchObject({ total: 2, nextCursor: null });
    expect(body.nodes).toHaveLength(2);
    expect(mockRequest).toHaveBeenCalledTimes(3);
  });

  it('the first page past the bound still reports an exact total: later memories are counted with a one-row read', async () => {
    const withTotal = (n: number, ...ns: ReturnType<typeof node>[]) => ({ findNodes: { hits: ns.map((x) => ({ node: x })), total: n } });
    mockRequest.mockResolvedValueOnce(scope()).mockResolvedValueOnce(withTotal(5, node('n1', 'mem-a', 'a:1'), node('n2', 'mem-a', 'a:2'))).mockResolvedValueOnce(withTotal(7, node('n9', 'mem-b', 'b:1')));
    const body = await (await get('?agent=ag&limit=2')).json();
    expect(body.total).toBe(12);
    expect(typeof body.nextCursor).toBe('string');
    expect(mockRequest.mock.calls[2][1]).toMatchObject({ memoryIds: ['mem-b'], limit: 1, offset: 0 });
    // A later page does not recount.
    mockRequest.mockClear();
    mockRequest.mockResolvedValueOnce(scope()).mockResolvedValueOnce(withTotal(5, node('n3', 'mem-a', 'a:3'))).mockResolvedValue(withTotal(5));
    const next = await (await get(`?agent=ag&limit=2&cursor=${encodeURIComponent(body.nextCursor)}`)).json();
    expect(next.total).toBeUndefined();
  });

  it('a failed read is a 502 with the page left empty, never a short list that looks complete', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    mockRequest.mockResolvedValueOnce(scope()).mockRejectedValueOnce(new Error('boom'));
    const res = await get('?agent=ag');
    expect(res.status).toBe(502);
    expect(await res.json()).not.toHaveProperty('nodes');
  });

  it('scope=system reads the system memory only, with the slim list and no body field', async () => {
    mockRequest.mockResolvedValueOnce(scope({ systemMemoryId: 'mem-sys' })).mockResolvedValueOnce({ findNodes: { hits: [{ node: node('s1', 'mem-sys', 'conversations:setup') }], total: 1 } }).mockResolvedValue({ findNodes: { hits: [], total: 1 } });
    const body = await (await get('?agent=ag&scope=system')).json();
    expect(mockRequest.mock.calls[1][0]).toBe(AGENT_SYSTEM_NODES_QUERY);
    expect(mockRequest.mock.calls.some((c) => c[0] === GRAPH_NODES_QUERY)).toBe(false);
    expect(mockRequest.mock.calls.filter((c) => c[0] === AGENT_SYSTEM_NODES_QUERY).every((c) => c[1].memoryIds.length === 1 && c[1].memoryIds[0] === 'mem-sys')).toBe(true);
    expect(body.nodes[0]).toMatchObject({ id: 's1', loc: 'conversations:setup' });
    expect(body.nextCursor).toBe(null);
  });

  // portal#3071: the server leaves `system` nodes out of a findNodes read that names no type
  // (hrn:node:hadronmemory.com:specs:cor:api:090:02), and conversations, stages and partials are `system` nodes.
  describe('scope=system against the server\'s node-type default (#3071)', () => {
    const typed = (id: string, loc: string, nodeType: string) => ({ ...node(id, 'mem-sys', loc), nodeType });
    const stored = [
      typed('c1', 'conversations:welcome', 'system'),
      typed('s1', 'conversations:welcome:greet', 'system'),
      typed('p1', 'prompts:partials:tone', 'system'),
      typed('i1', 'welcome', 'info'),
    ];
    /** findNodes as the server answers it: a named type returns that type, no type leaves `system` out. */
    function serveStored(rows = stored) {
      mockRequest.mockImplementation((doc: string, vars: { nodeType?: string; offset: number; limit: number }) => {
        if (doc === AGENT_NODES_SCOPE_QUERY) return Promise.resolve(scope({ systemMemoryId: 'mem-sys' }));
        const named = /nodeType:\s*\$nodeType/.test(doc) ? vars.nodeType : undefined;
        const match = rows.filter((n) => (named ? n.nodeType === named : n.nodeType !== 'system'));
        return Promise.resolve(hits(...match.slice(vars.offset, vars.offset + vars.limit)));
      });
    }
    const locs = async () => (await (await get('?agent=ag&scope=system')).json()).nodes.map((n: { loc: string }) => n.loc).sort();

    it('returns the conversations, stages and partials, which are system nodes, with the other types', async () => {
      serveStored();
      expect(await locs()).toEqual(['conversations:welcome', 'conversations:welcome:greet', 'prompts:partials:tone', 'welcome']);
    });

    it('returns a node once when both reads answer it', async () => {
      mockRequest.mockImplementation((doc: string, vars: { offset: number }) => Promise.resolve(
        doc === AGENT_NODES_SCOPE_QUERY ? scope({ systemMemoryId: 'mem-sys' }) : vars.offset === 0 ? hits(typed('c1', 'conversations:welcome', 'system')) : hits(),
      ));
      expect(await locs()).toEqual(['conversations:welcome']);
    });

    it('fails the whole list when the system-type read fails, never a list without its conversations', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      mockRequest.mockImplementation((doc: string, vars: { nodeType?: string }) => {
        if (doc === AGENT_NODES_SCOPE_QUERY) return Promise.resolve(scope({ systemMemoryId: 'mem-sys' }));
        return vars.nodeType === 'system' ? Promise.reject(new Error('boom')) : Promise.resolve(hits());
      });
      const res = await get('?agent=ag&scope=system');
      expect(res.status).toBe(502);
      expect(await res.json()).not.toHaveProperty('nodes');
    });
  });

  it('the slim system list selects exactly what the row lists read, and no body field', () => {
    expect(nodeSelection(AGENT_SYSTEM_NODES_QUERY)).toEqual(['description', 'id', 'loc', 'memoryId', 'name', 'nodeType']);
    for (const body of ['content', 'abstract', 'data', 'tokens', 'outgoingEdges']) expect(AGENT_SYSTEM_NODES_QUERY).not.toMatch(new RegExp(`\\b${body}\\b`));
  });

  it('the per-node read selects data and content, raw, scoped to one memory', () => {
    expect(AGENT_SYSTEM_NODE_BODY_QUERY).toMatch(/node\(ref: \$ref, memoryRef: \$memoryRef, raw: true\)/);
    expect(nodeSelection(AGENT_SYSTEM_NODE_BODY_QUERY.replace('query', 'query').replace(/node\(ref[^)]*\)/, 'node'))).toEqual(expect.arrayContaining(['content', 'data', 'id', 'loc']));
  });

  describe('scope=node (the one opened conversation or partial)', () => {
    it('reads data and content of that loc in the system memory, as the caller', async () => {
      mockRequest.mockResolvedValueOnce(scope({ systemMemoryId: 'mem-sys' })).mockResolvedValueOnce({ node: { id: 's1', memoryId: 'mem-sys', loc: 'prompts:partials:x', data: { a: 1 }, content: 'body' } });
      const res = await get('?agent=ag&scope=node&loc=prompts%3Apartials%3Ax');
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ node: { id: 's1', loc: 'prompts:partials:x', data: { a: 1 }, content: 'body' } });
      expect(mockRequest.mock.calls[1][0]).toBe(AGENT_SYSTEM_NODE_BODY_QUERY);
      expect(mockRequest.mock.calls[1][1]).toEqual({ ref: 'prompts:partials:x', memoryRef: 'mem-sys' });
      expect(new Set(tokensSeen)).toEqual(new Set(['tok-caller']));
    });

    it('needs a loc, and an agent with no system memory is a 404, before any node read', async () => {
      expect((await get('?agent=ag&scope=node')).status).toBe(400);
      mockRequest.mockResolvedValueOnce(scope({ systemMemoryId: null }));
      expect((await get('?agent=ag&scope=node&loc=a')).status).toBe(404);
      expect(mockRequest.mock.calls.some((c) => c[0] === AGENT_SYSTEM_NODE_BODY_QUERY)).toBe(false);
    });

    it('a node that is not there is a 404, a failed read is a 502, never an empty node', async () => {
      mockRequest.mockResolvedValueOnce(scope({ systemMemoryId: 'mem-sys' })).mockResolvedValueOnce({ node: null });
      expect((await get('?agent=ag&scope=node&loc=a')).status).toBe(404);
      mockRequest.mockReset();
      mockRequest.mockResolvedValueOnce(scope({ systemMemoryId: 'mem-sys' })).mockRejectedValueOnce(new Error('boom'));
      const res = await get('?agent=ag&scope=node&loc=a');
      expect(res.status).toBe(502);
      expect(await res.json()).not.toHaveProperty('node');
    });

    it('refuses a node of another memory', async () => {
      mockRequest.mockResolvedValueOnce(scope({ systemMemoryId: 'mem-sys' })).mockResolvedValueOnce({ node: { id: 'x', memoryId: 'mem-other', loc: 'a', data: null, content: 'secret' } });
      const res = await get('?agent=ag&scope=node&loc=a');
      expect(res.status).toBe(404);
      expect(JSON.stringify(await res.json())).not.toContain('secret');
    });
  });

  it('scope=system with no system memory is an empty list without a node read', async () => {
    mockRequest.mockResolvedValueOnce(scope({ systemMemoryId: null }));
    const body = await (await get('?agent=ag&scope=system')).json();
    expect(body.nodes).toEqual([]);
    expect(mockRequest).toHaveBeenCalledTimes(1);
  });
});
