/**
 * portal#1700: the Nodes tab's two paging doors. Both run as the viewer, pin a
 * singleton memory scope, answer an unreadable memory with the SAME empty page
 * an admitted empty one gets, and turn a transport failure into a retryable
 * failure, never an empty page.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MEMORY_SCOPE_QUERY, NODES_PAGE_QUERY, NODES_SEARCH_PAGE_QUERY, NODE_CHILDREN_QUERY, NODE_LOCS_QUERY, LOC_SEGMENTS_QUERY } from '$lib/server/queries';
import { fakeFindNodesChildren, fakeFindNodesLocs } from '$lib/test/fakeFindNodesChildren';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));

const MEM = 'mem-1';
const rows = (n: number, memoryId = MEM) =>
  Array.from({ length: n }, (_, i) => ({ id: `n${i}`, loc: `a:n${String(i).padStart(3, '0')}`, name: `N${i}`, memoryId }));

// portal#2685: the server's memoryLocSegments over the fixture: the next segment under the parent, in
// sibling order (node-backed first), a segment with no node at the loc itself marked hasNode:false.
// The cursor is the offset into that list, as an opaque string.
function fakeSegments(tree: ReturnType<typeof rows>, vars: Record<string, unknown>) {
  const parent = vars.parentLoc as string;
  const under = tree.filter((n) => parent === '' || n.loc.startsWith(`${parent}:`));
  const names = new Map<string, boolean>();
  for (const n of under) {
    const rest = parent === '' ? n.loc : n.loc.slice(parent.length + 1);
    const seg = rest.split(':')[0];
    names.set(seg, (names.get(seg) ?? false) || !rest.includes(':'));
  }
  const all = [...names].map(([segment, hasNode]) => ({ segment, hasNode, memoryId: MEM }));
  const start = vars.after ? Number(vars.after) : 0;
  const limit = Math.min(200, (vars.limit as number) ?? 20);
  const items = all.slice(start, start + limit);
  const hasMore = start + limit < all.length;
  return { memoryLocSegments: { hasMore, endCursor: hasMore ? String(start + limit) : null, items } };
}

type Opts = { readable?: boolean; tree?: ReturnType<typeof rows>; fail?: boolean };
function serve({ readable = true, tree = rows(45), fail = false }: Opts = {}) {
  mockRequest.mockImplementation(async (doc: string, vars?: Record<string, unknown>) => {
    if (doc === MEMORY_SCOPE_QUERY) return { memory: readable ? { id: MEM, urn: 'hrn:mem:acme.com:m' } : null };
    if (fail) throw new Error('boom');
    if (doc === NODES_PAGE_QUERY || doc === NODES_SEARCH_PAGE_QUERY) {
      const off = vars!.offset as number;
      const lim = vars!.limit as number;
      return { findNodes: { hits: tree.slice(off, off + lim).map((node) => ({ node })) } };
    }
    if (doc === NODE_CHILDREN_QUERY) return fakeFindNodesChildren(tree, MEM)(vars);
    if (doc === NODE_LOCS_QUERY) return fakeFindNodesLocs(tree, MEM)(vars);
    if (doc === LOC_SEGMENTS_QUERY) return fakeSegments(tree, vars!);
    throw new Error(`unexpected document ${doc.slice(0, 40)}`);
  });
}

beforeEach(() => {
  mockRequest.mockReset();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

async function call(door: 'page' | 'children', search: string, token: string | null = 'tok', id = MEM, user: { id: string } | null = { id: 'user-1' }) {
  const mod = door === 'page' ? await import('./page/+server') : await import('./children/+server');
  const res = await mod.GET({
    params: { id },
    locals: { token, user },
    url: new URL(`http://localhost/app/memories/${id}/nodes/${door}${search}`),
  } as never);
  return { status: res.status, cache: res.headers.get('cache-control'), body: await res.json() };
}
const docs = () => mockRequest.mock.calls.map(([d]) => d);

describe.each(['page', 'children'] as const)('GET nodes/%s', (door) => {
  // The page door pages by `offset`; the tree door by the server's `after` cursor (portal#2907: it carries no
  // node window any more, so a stale `nodeOffset` is simply not read). `harmlessQuery` is a query each door
  // answers with a normal read.
  const harmlessQuery = door === 'page' ? '?offset=0' : '?parent=';

  it('refuses with no token, before any read', async () => {
    serve();
    const r = await call(door, harmlessQuery, null);
    expect(r.status).toBe(401);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  if (door === 'page') {
    it.each(['', '?offset=', '?offset=-1', '?offset=1.5', '?offset=abc', '?offset=1&offset=2', '?offset=2147483648'])(
      'a bad offset (%s) is a 400 before any read',
      async (search) => {
        serve();
        const r = await call(door, search);
        expect(r.status).toBe(400);
        expect(r.body).toEqual({ failed: true });
        expect(mockRequest).not.toHaveBeenCalled();
      },
    );

    it('reads at the largest GraphQL Int offset', async () => {
      serve();
      expect((await call(door, '?offset=2147483647')).status).toBe(200);
    });
  }

  it('an unreadable or concealed memory answers the SAME empty page an empty one does', async () => {
    serve({ readable: false });
    const hidden = await call(door, harmlessQuery);
    serve({ tree: [] });
    const empty = await call(door, harmlessQuery);
    expect(hidden.status).toBe(200);
    expect(hidden.body).toEqual(door === 'page' ? { rows: [], hasMore: false } : { rows: [], hasMore: false, endCursor: null, shadows: [] });
    expect(hidden.body).toEqual(empty.body);
    // and it never read nodes for the unreadable one
    serve({ readable: false });
    mockRequest.mockClear();
    await call(door, harmlessQuery);
    expect(docs()).toEqual([MEMORY_SCOPE_QUERY]);
  });

  it('a failed read is a retryable failure, not an empty page', async () => {
    serve({ fail: true });
    const r = await call(door, harmlessQuery);
    expect(r.body).toEqual({ failed: true });
    expect(r.body.rows).toBeUndefined();
  });

  it('answers no-store', async () => {
    serve();
    expect((await call(door, harmlessQuery)).cache).toBe('no-store');
  });

  it('resolves the route ref with the viewer and pins the RESOLVED id, not the URL value', async () => {
    serve();
    await call(door, harmlessQuery, 'tok', 'hrn:mem:acme.com:m');
    const scope = mockRequest.mock.calls.find(([d]) => d === MEMORY_SCOPE_QUERY)!;
    expect(scope[1]).toEqual({ ref: 'hrn:mem:acme.com:m' });
    const read = mockRequest.mock.calls.find(([d]) => d === NODES_PAGE_QUERY || d === LOC_SEGMENTS_QUERY)!;
    expect(read[1]).toMatchObject({ memoryId: MEM });
  });
});

describe('GET nodes/children (portal#2685)', () => {
  const kids = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `n${i}`, loc: `a:n${String(i).padStart(3, '0')}`, name: `N${i}`, memoryId: MEM }));

  it('lists a node-less branch as hasNode:false, in the server order, with the node data joined by loc', async () => {
    serve({ tree: [{ id: 'x', loc: 'a', name: 'A', memoryId: MEM }, { id: 'y', loc: 'ghost:deep', name: 'Deep', memoryId: MEM }] });
    const r = await call('children', '?parent=');
    expect(r.body.rows.map((x: { loc: string; hasNode: boolean; id: string }) => [x.loc, x.hasNode])).toEqual([['a', true], ['ghost', false]]);
    expect(r.body.rows[0].id).toBe('x');
    expect(r.body.rows[1].id).toBe('segment:mem-1:ghost');
  });

  it('reads the server cursor page by page and asks for each page\'s node-backed locs by exact loc', async () => {
    serve({ tree: kids(45) });
    const first = await call('children', '?parent=a');
    expect(first.body.rows).toHaveLength(20);
    expect(first.body.hasMore).toBe(true);
    expect(first.body.endCursor).toBe('20');
    const second = await call('children', `?parent=a&after=${first.body.endCursor}`);
    const read = mockRequest.mock.calls.filter(([d]) => d === NODE_LOCS_QUERY).at(-1)!;
    expect(read[1]).toMatchObject({ memoryId: MEM, limit: 200, offset: 0 });
    expect((read[1] as { locs: string[] }).locs).toEqual(kids(45).slice(20, 40).map((k) => k.loc));
    expect(second.body.rows.map((x: { name: string }) => x.name)[0]).toBe('N20');
    const third = await call('children', `?parent=a&after=${second.body.endCursor}`);
    expect(third.body.rows).toHaveLength(5);
    expect(third.body).toMatchObject({ hasMore: false, endCursor: null });
  });

  it('a hasNode segment with no node in the children read is kept as a branch, not dropped or thrown on', async () => {
    mockRequest.mockImplementation(async (doc: string) => {
      if (doc === MEMORY_SCOPE_QUERY) return { memory: { id: MEM, urn: 'hrn:mem:acme.com:m' } };
      if (doc === LOC_SEGMENTS_QUERY) return { memoryLocSegments: { hasMore: false, endCursor: null, items: [{ segment: 'a', hasNode: true, memoryId: MEM }] } };
      if (doc === NODE_LOCS_QUERY) return { findNodes: { hits: [] } };
      throw new Error('unexpected');
    });
    const r = await call('children', '?parent=');
    expect(r.body.rows).toHaveLength(1);
    expect(r.body.rows[0]).toMatchObject({ loc: 'a', name: 'a', hasNode: false });
  });

  // portal#2924: what the page says about a folded shadowed segment is part of the door's answer, so the client can
  // keep the shadowed memory's children under the row that replaced it. It must reach the JSON the client parses.
  it('a shadowed inherited segment is folded and named in the door\'s answer', async () => {
    const BASE = 'mem-base';
    mockRequest.mockImplementation(async (doc: string) => {
      if (doc === MEMORY_SCOPE_QUERY) return { memory: { id: MEM, urn: 'hrn:mem:acme.com:m' } };
      if (doc === LOC_SEGMENTS_QUERY) return { memoryLocSegments: { hasMore: false, endCursor: null, items: [{ segment: 'a', hasNode: true, memoryId: MEM }, { segment: 'a', hasNode: true, memoryId: BASE }] } };
      if (doc === NODE_LOCS_QUERY) return { findNodes: { hits: [{ node: { id: 'own-a', loc: 'a', name: 'A', description: null, nodeType: 'info', tags: [], seq: null, isRunnable: null, memoryId: MEM, commentSummary: null } }] } };
      throw new Error('unexpected');
    });
    const r = await call('children', '?parent=');
    expect(r.body.rows.map((x: { id: string; hasNode: boolean }) => [x.id, x.hasNode])).toEqual([['own-a', true]]);
    expect(r.body.shadows).toEqual([{ loc: 'a', memoryId: BASE, into: MEM }]);
  });

  it('pages a MIXED parent: node-less and node-backed rows interleaved keep each node on its own row', async () => {
    // 30 segments; every third one has no node of its own (only a deeper descendant).
    const tree = Array.from({ length: 30 }, (_, i) =>
      i % 3 === 2
        ? { id: `d${i}`, loc: `p:s${String(i).padStart(2, '0')}:deep`, name: `Deep${i}`, memoryId: MEM }
        : { id: `n${i}`, loc: `p:s${String(i).padStart(2, '0')}`, name: `N${i}`, memoryId: MEM });
    serve({ tree });
    const first = await call('children', '?parent=p');
    const second = await call('children', `?parent=p&after=${first.body.endCursor}`);
    const all = [...first.body.rows, ...second.body.rows] as Array<{ loc: string; hasNode: boolean; id: string }>;
    expect(all).toHaveLength(30);
    all.forEach((r, i) => {
      expect(r.hasNode).toBe(i % 3 !== 2);
      if (r.hasNode) expect(r.id).toBe(`n${i}`);
    });
  });

  it('joins an inherited branch by ITS memory id: a node of the base memory keeps its link, a foreign-memory node does not', async () => {
    const BASE = 'mem-base';
    const run = async (nodeMem: string) => {
      mockRequest.mockImplementation(async (doc: string) => {
        if (doc === MEMORY_SCOPE_QUERY) return { memory: { id: MEM, urn: 'hrn:mem:acme.com:m' } };
        if (doc === LOC_SEGMENTS_QUERY) return { memoryLocSegments: { hasMore: false, endCursor: null, items: [{ segment: 'a', hasNode: true, memoryId: BASE }] } };
        if (doc === NODE_LOCS_QUERY) return { findNodes: { hits: [{ node: { id: 'x', loc: 'a', name: 'A', memoryId: nodeMem } }] } };
        throw new Error('unexpected');
      });
      return (await call('children', '?parent=')).body.rows[0];
    };
    expect(await run(BASE)).toMatchObject({ id: 'x', hasNode: true, memoryId: BASE });
    // A node of another memory is never joined to the BASE segment. (The locs read is for the viewed memory, so a
    // real answer carries only memories in its chain; one that is the winner at the loc folds the segment away, and
    // either way no row of BASE shows that node.)
    expect((await run('mem-other'))?.id).not.toBe('x');
  });

  it('logs a mismatch when a node-backed segment finds no node in the locs read', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mockRequest.mockImplementation(async (doc: string) => {
      if (doc === MEMORY_SCOPE_QUERY) return { memory: { id: MEM, urn: 'hrn:mem:acme.com:m' } };
      if (doc === LOC_SEGMENTS_QUERY) return { memoryLocSegments: { hasMore: false, endCursor: null, items: [{ segment: 'a', hasNode: true, memoryId: MEM }] } };
      if (doc === NODE_LOCS_QUERY) return { findNodes: { hits: [] } };
      throw new Error('unexpected');
    });
    await call('children', '?parent=');
    expect(warn.mock.calls.some(([m]) => String(m).includes('mismatch'))).toBe(true);
  });

  it('keeps the server order of the segments: nothing re-sorts them by name', async () => {
    mockRequest.mockImplementation(async (doc: string) => {
      if (doc === MEMORY_SCOPE_QUERY) return { memory: { id: MEM, urn: 'hrn:mem:acme.com:m' } };
      if (doc === LOC_SEGMENTS_QUERY) return { memoryLocSegments: { hasMore: false, endCursor: null, items: ['zeta', 'alpha', 'mid'].map((segment) => ({ segment, hasNode: false, memoryId: MEM })) } };
      throw new Error('unexpected');
    });
    const r = await call('children', '?parent=');
    expect(r.body.rows.map((x: { name: string }) => x.name)).toEqual(['zeta', 'alpha', 'mid']);
  });

  it('refuses a stale ?offset= instead of answering page one forever', async () => {
    serve();
    const r = await call('children', '?parent=a&offset=20');
    expect(r.status).toBe(400);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  // portal#2920: every spelling of the retired window parameter is refused, not only a non-zero value.
  it.each(['?parent=a&offset=', '?parent=a&offset=0', '?parent=a&offset=1&offset=2'])('refuses the stale %s before any read', async (search) => {
    serve();
    const r = await call('children', search);
    expect(r.status).toBe(400);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  // portal#2920: the other retired parameter, `nodeOffset` (the tree's node window before portal#2907), is not
  // refused: it is simply not read, so it neither changes the answer nor reaches the server.
  it.each(['&nodeOffset=20', '&nodeOffset=', '&nodeOffset=abc', '&nodeOffset=1&nodeOffset=2'])('ignores a stale %s: the same page, and it is never sent', async (stale) => {
    serve();
    const plain = await call('children', '?parent=a');
    const plainReads = mockRequest.mock.calls.map(([d, v]) => [d, v]);
    mockRequest.mockClear();
    serve();
    const r = await call('children', `?parent=a${stale}`);
    expect(r.status).toBe(200);
    expect(r.body).toEqual(plain.body);
    expect(mockRequest.mock.calls.map(([d, v]) => [d, v])).toEqual(plainReads);
    expect(JSON.stringify(mockRequest.mock.calls)).not.toContain('nodeOffset');
  });

  it('adds no node-type filter of its own and reads no children when nothing is node-backed', async () => {
    serve({ tree: [{ id: 'y', loc: 'ghost:deep', name: 'Deep', memoryId: MEM }] });
    await call('children', '?parent=');
    const seg = mockRequest.mock.calls.find(([d]) => d === LOC_SEGMENTS_QUERY)!;
    expect(seg[1]).toEqual({ memoryId: MEM, parentLoc: '', limit: 20, after: null });
    expect(docs()).not.toContain(NODE_LOCS_QUERY);
    expect(docs()).not.toContain(NODE_CHILDREN_QUERY);
  });

  it.each(['?after=', '?after=a&after=b', `?after=${'x'.repeat(2049)}`])('a bad cursor (%s) is a 400 before any read', async (search) => {
    serve();
    const r = await call('children', search);
    expect(r.status).toBe(400);
    expect(mockRequest).not.toHaveBeenCalled();
  });
});

describe('GET nodes/page', () => {
  it('asks 51 rows from the offset, shows 50, and never reads memoryNodes/memoryEdges', async () => {
    serve({ tree: rows(120) });
    const r = await call('page', '?offset=0');
    const read = mockRequest.mock.calls.find(([d]) => d === NODES_PAGE_QUERY)!;
    expect(read[1]).toEqual({ memoryId: MEM, limit: 51, offset: 0 });
    expect(r.body.rows).toHaveLength(50);
    expect(r.body.hasMore).toBe(true);
    expect(docs().every((d: string) => !/memoryNodes|memoryEdges/.test(d))).toBe(true);
  });

  it('the last page says no more (51st row is never returned)', async () => {
    serve({ tree: rows(120) });
    const r = await call('page', '?offset=100');
    expect(r.body.rows).toHaveLength(20);
    expect(r.body.hasMore).toBe(false);
  });

  it('a page of exactly 50 is complete', async () => {
    serve({ tree: rows(50) });
    const r = await call('page', '?offset=0');
    expect(r.body.rows).toHaveLength(50);
    expect(r.body.hasMore).toBe(false);
  });

  it('keeps each hit its OWN memory identity (inherited rows are not rewritten to the route memory)', async () => {
    const own = { ...rows(1)[0], memory: { id: MEM, urn: 'hrn:mem:acme.com:m', name: 'M' } };
    const base = { id: 'b1', loc: 'base:x', name: 'B', memoryId: 'mem-base', memory: { id: 'mem-base', urn: 'hrn:mem:acme.com:base', name: 'Base' } };
    serve({ tree: [own, base] as never });
    const r = await call('page', '?offset=0');
    expect(r.body.rows.map((x: { memoryId: string }) => x.memoryId)).toEqual([MEM, 'mem-base']);
    expect(r.body.rows[1].memory.id).toBe('mem-base');
  });
});

describe('GET nodes/page?q (portal#2693)', () => {
  it('searches on the server: keyword mode, the memory pinned, 51 rows from the offset', async () => {
    serve({ tree: rows(120) });
    const r = await call('page', '?offset=50&q=%20hello%20world%20');
    const read = mockRequest.mock.calls.find(([d]) => d === NODES_SEARCH_PAGE_QUERY)!;
    expect(read[1]).toEqual({ memoryId: MEM, query: 'hello world', mode: 'keyword', sort: null, createdBy: null, updatedAfter: null, nodeTypes: null, tags: null, contentScope: null, limit: 51, offset: 50 });
    expect(NODES_SEARCH_PAGE_QUERY).toMatch(/memoryRefs: \[\$memoryId\]/);
    expect(docs()).not.toContain(NODES_PAGE_QUERY);
    expect(r.body.rows).toHaveLength(50);
    expect(r.body.hasMore).toBe(true);
  });

  it.each(['', '&q=', '&q=%20%20'])('an absent or blank q (%s) browses exactly as before', async (q) => {
    serve({ tree: rows(60) });
    await call('page', `?offset=0${q}`);
    expect(docs()).toContain(NODES_PAGE_QUERY);
    expect(docs()).not.toContain(NODES_SEARCH_PAGE_QUERY);
  });

  it('refuses a repeated q and a q over the cap with a 400 before any read; the cap itself passes', async () => {
    serve();
    for (const search of ['?offset=0&q=a&q=b', `?offset=0&q=${'x'.repeat(201)}`]) {
      const r = await call('page', search);
      expect(r.status).toBe(400);
      expect(r.body).toEqual({ failed: true });
    }
    expect(mockRequest).not.toHaveBeenCalled();
    expect((await call('page', `?offset=0&q=${'x'.repeat(200)}`)).status).toBe(200);
  });

  it('an unreadable memory answers the same empty page for a search, and reads nothing', async () => {
    serve({ readable: false });
    const r = await call('page', '?offset=0&q=secret');
    expect(r.body).toEqual({ rows: [], hasMore: false });
    expect(docs()).toEqual([MEMORY_SCOPE_QUERY]);
  });

  it('a failed search is a retryable failure, never an empty result', async () => {
    serve({ fail: true });
    const r = await call('page', '?offset=0&q=x');
    expect(r.body).toEqual({ failed: true });
  });
});

describe('GET nodes/page filters and sort (portal#2693 step 1)', () => {
  const vars = () => mockRequest.mock.calls.find(([d]) => d === NODES_SEARCH_PAGE_QUERY)![1] as Record<string, unknown>;

  it('passes types, tags, sort and the changed window to findNodes, and no query or mode for a filter-only list', async () => {
    serve({ tree: rows(60) });
    const now = Date.now();
    const r = await call('page', '?offset=0&type=info&type=prompt&type=info&tag=a&tag=b&sort=updated&changed=7d');
    const v = vars();
    expect(v).toMatchObject({ memoryId: MEM, query: null, mode: null, sort: 'updatedAt', nodeTypes: ['info', 'prompt'], tags: ['a', 'b'], createdBy: null, limit: 51, offset: 0 });
    const ms = now - Date.parse(v.updatedAfter as string);
    expect(Math.abs(ms - 7 * 86_400_000)).toBeLessThan(10_000);
    expect(r.body.rows).toHaveLength(50);
    expect(docs()).not.toContain(NODES_PAGE_QUERY);
  });

  it("'my nodes' is the signed-in user of the token, and is refused with no user", async () => {
    serve();
    await call('page', '?offset=0&mine=1');
    expect(vars().createdBy).toBe('user-1');
    mockRequest.mockClear();
    const r = await call('page', '?offset=0&mine=1', 'tok', MEM, null);
    expect(r.status).toBe(400);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('a client-supplied user id is ignored: createdBy is never read from the URL', async () => {
    serve();
    await call('page', '?offset=0&createdBy=someone-else&userId=someone-else');
    expect(docs()).toContain(NODES_PAGE_QUERY);
    expect(docs()).not.toContain(NODES_SEARCH_PAGE_QUERY);
    mockRequest.mockClear();
    await call('page', '?offset=0&mine=1&createdBy=someone-else');
    expect(vars().createdBy).toBe('user-1');
  });

  it.each([
    '&type=system', '&type=record', '&type=comment', '&type=nope', '&type=info%0Aprompt',
    '&sort=seq', '&sort=score', '&sort=updated&sort=loc',
    '&changed=1y', '&changed=2026-01-01', '&changed=7d&changed=24h',
    '&mine=0', '&mine=true', '&mine=1&mine=1',
    `&tag=${'x'.repeat(101)}`, '&tag=a%00b',
    `&${Array.from({ length: 21 }, (_, i) => `tag=t${i}`).join('&')}`,
    `&${['info', 'reference', 'prompt', 'data', 'chat', 'abstract', 'info2'].map((t) => `type=${t}`).join('&')}`,
  ])('%s is a 400 before any read', async (extra) => {
    serve();
    const r = await call('page', `?offset=0${extra}`);
    expect(r.status).toBe(400);
    expect(r.body).toEqual({ failed: true });
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('the caps themselves pass: 20 tags, 100-char tag, every listed type', async () => {
    serve();
    const tags = Array.from({ length: 20 }, (_, i) => `tag=${'x'.repeat(100 - String(i).length)}${i}`).join('&');
    expect((await call('page', `?offset=0&${tags}`)).status).toBe(200);
    expect((await call('page', '?offset=0&type=info&type=reference&type=prompt&type=data&type=chat&type=abstract')).status).toBe(200);
  });

  it("'my nodes' with a client-sent userId is still the token's user", async () => {
    serve();
    await call('page', '?offset=0&mine=1&userId=someone-else');
    expect(vars().createdBy).toBe('user-1');
  });

  it('sort=relevance with no q is accepted and passed through; the server answers its unranked browse', async () => {
    serve({ tree: rows(5) });
    const r = await call('page', '?offset=0&sort=relevance');
    expect(r.status).toBe(200);
    expect(vars()).toMatchObject({ query: null, mode: null, sort: 'relevance' });
  });

  // portal#2839's amended gate opened `where` to this door, parsed and capped (see its own describe).
  it('never asks the server for vector, hybrid or deleted rows', async () => {
    serve();
    await call('page', '?offset=0&q=x&includeDeleted=true');
    expect(NODES_SEARCH_PAGE_QUERY).not.toMatch(/includeDeleted|vector|hybrid/);
    expect(vars().mode).toBe('keyword');
    expect(vars()).not.toHaveProperty('where');
  });

  it('an unreadable memory answers the same empty page for a filtered read, and reads nothing', async () => {
    serve({ readable: false });
    const r = await call('page', '?offset=0&type=info&mine=1');
    expect(r.body).toEqual({ rows: [], hasMore: false });
    expect(docs()).toEqual([MEMORY_SCOPE_QUERY]);
  });
});

describe('GET nodes/page comments scope (portal#2706 PR 1)', () => {
  const vars = () => mockRequest.mock.calls.find(([d]) => d === NODES_SEARCH_PAGE_QUERY)![1] as Record<string, unknown>;
  const asComment = { id: 'c1', isTopLevel: true, state: 'OPEN', anchorRevision: 2, deleted: false, author: { kind: 'USER', user: { id: 'u', handle: 'h', name: 'H', urn: null }, agent: null, worker: null, app: null }, target: { id: 't', name: 'Target', nodeType: 'info', revSeq: 3, urn: 'hrn:node:acme.com:m:t' } };

  it('comments and all pass the server enum; the pinned memory still scopes the read', async () => {
    serve();
    await call('page', '?offset=0&scope=comments');
    expect(vars()).toMatchObject({ memoryId: MEM, contentScope: 'COMMENTS', query: null, mode: null, limit: 51 });
    mockRequest.mockClear();
    serve();
    await call('page', '?offset=0&q=x&scope=all');
    expect(vars()).toMatchObject({ memoryId: MEM, contentScope: 'ALL', query: 'x', mode: 'keyword' });
  });

  it('the default stays content only: no scope param is the plain list, and scope=content sends no contentScope', async () => {
    serve();
    await call('page', '?offset=0');
    expect(docs()).toContain(NODES_PAGE_QUERY);
    expect(docs()).not.toContain(NODES_SEARCH_PAGE_QUERY);
    mockRequest.mockClear();
    serve();
    await call('page', '?offset=0&scope=content&q=x');
    expect(vars().contentScope).toBeNull();
  });

  it.each(['?offset=0&scope=regex', '?offset=0&scope=COMMENTS', '?offset=0&scope=all&scope=comments', '?offset=0&scope=__proto__'])(
    'refuses %s with a 400 before any read',
    async (search) => {
      serve();
      const r = await call('page', search);
      expect(r.status).toBe(400);
      expect(mockRequest).not.toHaveBeenCalled();
    },
  );

  it('a comment hit keeps its feedback shape as `comment`; a content hit has none', async () => {
    serve({ tree: [{ id: 'k1', loc: 'comments:c1', name: 'c', memoryId: MEM, asComment } as never, { id: 'n1', loc: 'a:n1', name: 'N', memoryId: MEM, asComment: null } as never] });
    const r = await call('page', '?offset=0&scope=all');
    expect(r.body.rows[0].comment).toMatchObject({ id: 'c1', target: { name: 'Target' } });
    expect(r.body.rows[0]).not.toHaveProperty('asComment');
    expect(r.body.rows[1]).not.toHaveProperty('comment');
  });

  it('the search selection reads asComment (author, target, anchor)', () => {
    expect(NODES_SEARCH_PAGE_QUERY).toMatch(/asComment\s*{[\s\S]*target\s*{/);
    expect(NODES_SEARCH_PAGE_QUERY).toMatch(/\$contentScope: NodeContentScope/);
  });

  it('an unreadable memory answers the same empty page and reads nothing', async () => {
    serve({ readable: false });
    const r = await call('page', '?offset=0&scope=comments');
    expect(r.body).toEqual({ rows: [], hasMore: false });
    expect(docs()).toEqual([MEMORY_SCOPE_QUERY]);
  });

  it('a cancelled or timed-out search is a retryable failure, and the search text never reaches the log', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    warn.mockClear();
    mockRequest.mockImplementation(async (doc: string) => {
      if (doc === MEMORY_SCOPE_QUERY) return { memory: { id: MEM } };
      throw Object.assign(new Error('canceling statement due to statement timeout: SECRET-PATTERN-42'), { request: { variables: { query: 'SECRET-PATTERN-42' } } });
    });
    const r = await call('page', '?offset=0&scope=comments&q=SECRET-PATTERN-42');
    expect(r.body).toEqual({ failed: true });
    expect(JSON.stringify(r)).not.toContain('SECRET-PATTERN-42');
    expect(JSON.stringify(warn.mock.calls.map((c) => c.map((a) => (a instanceof Error ? [a.name, a.message, a.stack] : a))))).not.toContain('SECRET-PATTERN-42');
  });
});

describe('GET nodes/page regex mode (portal#2706 PR 2)', () => {
  const vars = () => mockRequest.mock.calls.find(([d]) => d === NODES_SEARCH_PAGE_QUERY)![1] as Record<string, unknown>;
  const PATTERN = 'SECRET-(a|b)+$';

  it('mode=regex sends the pattern as the query in regex mode, keyword stays the default, and the memory stays pinned', async () => {
    serve();
    await call('page', `?offset=0&mode=regex&q=${encodeURIComponent(PATTERN)}`);
    expect(vars()).toMatchObject({ memoryId: MEM, query: PATTERN, mode: 'regex', limit: 51 });
    mockRequest.mockClear();
    serve();
    await call('page', '?offset=0&mode=keyword&q=x');
    expect(vars().mode).toBe('keyword');
  });

  it.each(['?offset=0&mode=vector&q=x', '?offset=0&mode=hybrid&q=x', '?offset=0&mode=REGEX&q=x', '?offset=0&mode=regex&mode=keyword&q=x', '?offset=0&mode=regex', '?offset=0&mode=regex&q=%20%20'])(
    'refuses %s with a 400 before any read',
    async (search) => {
      serve();
      const r = await call('page', search);
      expect(r.status).toBe(400);
      expect(mockRequest).not.toHaveBeenCalled();
    },
  );

  it('the 200-character cap: 201 is a 400 before any read naming no pattern text; 200 passes', async () => {
    serve();
    const r = await call('page', `?offset=0&mode=regex&q=${'a'.repeat(201)}`);
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.body)).not.toContain('aaaa');
    expect(mockRequest).not.toHaveBeenCalled();
    const ok = await call('page', `?offset=0&mode=regex&q=${'a'.repeat(200)}`);
    expect(ok.status).toBe(200);
    expect(vars().mode).toBe('regex');
  });

  it('an invalid pattern is its own answer, not a retryable failure, and the pattern reaches neither the response nor the log', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    warn.mockClear();
    mockRequest.mockImplementation(async (doc: string) => {
      if (doc === MEMORY_SCOPE_QUERY) return { memory: { id: MEM } };
      throw Object.assign(new Error(`invalid regular expression: ${PATTERN}`), {
        response: { errors: [{ message: `invalid regular expression: ${PATTERN}`, extensions: { code: 'BAD_USER_INPUT' } }] },
        request: { variables: { query: PATTERN } },
      });
    });
    const r = await call('page', `?offset=0&mode=regex&q=${encodeURIComponent(PATTERN)}`);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ invalid: true });
    expect(JSON.stringify(r)).not.toContain('SECRET');
    expect(JSON.stringify(warn.mock.calls.map((c) => c.map((a) => (a instanceof Error ? [a.name, a.message, a.stack] : a))))).not.toContain('SECRET');
  });

  it('BAD_USER_INPUT without regex mode is the retryable failure, never an invalid pattern (portal#2711)', async () => {
    // hrn:node:hadronmemory.com:specs:cor:api:090:01 gives every pattern refusal this code with no reason field, so the door cannot tell a pattern
    // from another refusal by anything but the mode of the request it built itself; keyword mode has no pattern.
    mockRequest.mockImplementation(async (doc: string) => {
      if (doc === MEMORY_SCOPE_QUERY) return { memory: { id: MEM } };
      throw Object.assign(new Error('bad input'), { response: { errors: [{ message: 'bad input', extensions: { code: 'BAD_USER_INPUT' } }] } });
    });
    const r = await call('page', '?offset=0&q=word');
    expect(r.body).toEqual({ failed: true });
  });

  it.each(['type=bogus', 'changed=1y', 'scope=nope', 'tag=%07'])('another bad parameter in regex mode (%s) is a 400 before any read, never an invalid pattern (portal#2711 item 1)', async (bad) => {
    const r = await call('page', `?offset=0&mode=regex&q=a&${bad}`);
    expect(r.status).toBe(400);
    expect(r.body).toEqual({ failed: true });
    expect(docs()).toEqual([]);
  });

  it('a server timeout in regex mode is a retryable failure, never an empty result or an invalid pattern', async () => {
    mockRequest.mockImplementation(async (doc: string) => {
      if (doc === MEMORY_SCOPE_QUERY) return { memory: { id: MEM } };
      throw Object.assign(new Error('canceling statement due to statement timeout'), { response: { errors: [{ message: 'timeout', extensions: { code: 'INTERNAL_SERVER_ERROR' } }] } });
    });
    const r = await call('page', `?offset=0&mode=regex&q=${encodeURIComponent(PATTERN)}`);
    expect(r.body).toEqual({ failed: true });
  });

  it('an unreadable memory answers the same empty page for a regex search and reads nothing', async () => {
    serve({ readable: false });
    const r = await call('page', '?offset=0&mode=regex&q=a');
    expect(r.body).toEqual({ rows: [], hasMore: false });
    expect(docs()).toEqual([MEMORY_SCOPE_QUERY]);
  });
});

describe('GET nodes/children: the parent argument', () => {
  it('no parent reads the top level (parentLoc "") at the default page of 20, from the first cursor', async () => {
    serve();
    const r = await call('children', '');
    const read = mockRequest.mock.calls.find(([d]) => d === LOC_SEGMENTS_QUERY)!;
    expect(read[1]).toEqual({ memoryId: MEM, parentLoc: '', limit: 20, after: null });
    expect(r.body.rows.length).toBeLessThanOrEqual(20);
  });

  it('a parent loc is only ever the parentLoc argument under the pinned memory', async () => {
    serve({ tree: Array.from({ length: 9 }, (_, i) => ({ id: `k${i}`, loc: `a:b:c${i}`, name: `C${i}`, memoryId: MEM })) });
    await call('children', '?parent=a%3Ab&after=7');
    const seg = mockRequest.mock.calls.find(([d]) => d === LOC_SEGMENTS_QUERY)!;
    expect(seg[1]).toEqual({ memoryId: MEM, parentLoc: 'a:b', limit: 20, after: '7' });
    const read = mockRequest.mock.calls.find(([d]) => d === NODE_LOCS_QUERY)!;
    expect(read[1]).toEqual({ memoryId: MEM, locs: ['a:b:c7', 'a:b:c8'], limit: 200, offset: 0 });
  });

  it('a malicious parent (another memory urn, repeated, or oversized) cannot widen scope', async () => {
    serve();
    const urn = await call('children', `?parent=${encodeURIComponent('hrn:node:evil.com:other:x')}`);
    expect(urn.status).toBe(200);
    expect(mockRequest.mock.calls.find(([d]) => d === LOC_SEGMENTS_QUERY)![1]).toMatchObject({ memoryId: MEM });
    expect((await call('children', '?parent=a&parent=b')).status).toBe(400);
    expect((await call('children', `?parent=${'x'.repeat(513)}`)).status).toBe(400);
  });
});

describe('GET nodes/page objectType (portal#2838)', () => {
  const vars = () => mockRequest.mock.calls.find(([d]) => d === NODES_SEARCH_PAGE_QUERY)![1] as Record<string, unknown>;

  it('narrows by the collection through findNodes filter.objectType', async () => {
    serve();
    const r = await call('page', '?offset=0&objectType=competitor');
    expect(r.status).toBe(200);
    expect(vars()).toMatchObject({ objectType: 'competitor', query: null, mode: null });
    expect(NODES_SEARCH_PAGE_QUERY).toMatch(/objectType:\s*\$objectType/);
  });

  it('no objectType param sends none: the narrowed read is the same request as before', async () => {
    serve();
    await call('page', '?offset=0&type=info');
    expect(vars()).not.toHaveProperty('objectType');
  });

  it.each(['&objectType=a&objectType=b', `&objectType=${'x'.repeat(101)}`, '&objectType=a%00b'])('%s is a 400 before any read', async (extra) => {
    serve();
    const r = await call('page', `?offset=0${extra}`);
    expect(r.status).toBe(400);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('the cap itself passes', async () => {
    serve();
    expect((await call('page', `?offset=0&objectType=${'x'.repeat(100)}`)).status).toBe(200);
  });
});

// portal#2839 gate conditions 1-5: the door takes two more named parameters, `where` and
// `sortProperty`, each parsed and capped here, and carries the server's refusal and notice.
describe('GET nodes/page property filter and sort (portal#2839)', () => {
  const where = { or: [{ path: ['stage'], eq: 'seed' }, { field: 'data', path: ['n'], as: 'number', gt: 1 }] };
  const sort = { path: ['funding', 'usd'], field: 'properties', as: 'number', direction: 'desc' };
  const p = (name: string, v: unknown) => `&${name}=${encodeURIComponent(typeof v === 'string' ? v : JSON.stringify(v))}`;
  const vars = () => mockRequest.mock.calls.find(([d]) => d === NODES_SEARCH_PAGE_QUERY)![1] as Record<string, unknown>;
  const refuse = (code: string) => mockRequest.mockImplementation(async (doc: string) => {
    if (doc === MEMORY_SCOPE_QUERY) return { memory: { id: MEM, urn: 'hrn:mem:acme.com:m' } };
    throw Object.assign(new Error('secret text'), { response: { errors: [{ message: 'secret text', extensions: { code } }] } });
  });

  it('forwards both as findNodes filter.where and sortProperty, in the viewer singleton scope', async () => {
    serve();
    const r = await call('page', `?offset=0${p('where', where)}${p('sortProperty', sort)}`);
    expect(r.status).toBe(200);
    expect(vars()).toMatchObject({ memoryId: MEM, where, sortProperty: sort });
    expect(NODES_SEARCH_PAGE_QUERY).toMatch(/where:\s*\$where/);
    expect(NODES_SEARCH_PAGE_QUERY).toMatch(/sortProperty:\s*\$sortProperty/);
    expect(NODES_SEARCH_PAGE_QUERY).toMatch(/\bdegraded\b/);
  });

  it('without them neither is sent', async () => {
    serve();
    await call('page', '?offset=0&type=info');
    expect(vars()).not.toHaveProperty('where');
    expect(vars()).not.toHaveProperty('sortProperty');
  });

  it('no other parameter reaches the server', async () => {
    serve();
    await call('page', `?offset=0${p('where', where)}&memoryIds=other&includeDeleted=1`);
    expect(vars()).not.toHaveProperty('memoryIds');
    expect(vars()).not.toHaveProperty('includeDeleted');
  });

  it.each([
    ['an oversize where', p('where', { path: ['a'], eq: 'x'.repeat(4096) })],
    ['a malformed where', p('where', '{')],
    ['a where outside the grammar', p('where', { path: ['a'], eq: 1, memoryIds: [] })],
    ['a repeated where', p('where', where) + p('where', where)],
    ['an empty where', '&where='],
    ['a bad sort root', p('sortProperty', { ...sort, field: 'content' })],
    ['a bad sort cast', p('sortProperty', { ...sort, as: 'json' })],
    ['a long sort path', p('sortProperty', { path: Array.from({ length: 9 }, () => 'a') })],
    ['a sort that is not JSON', p('sortProperty', 'loc')],
    ['an oversize sort text', p('sortProperty', JSON.stringify(sort) + ' '.repeat(1024))],
    ['a repeated sort', p('sortProperty', sort) + p('sortProperty', sort)],
    ['both sorts at once', p('sortProperty', sort) + '&sort=loc'],
  ])('%s is a 400 before any read', async (_name, extra) => {
    serve();
    const r = await call('page', `?offset=0${extra}`);
    expect(r.status).toBe(400);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('an unreadable memory answers the same empty page', async () => {
    serve({ readable: false });
    const r = await call('page', `?offset=0${p('where', where)}`);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ rows: [], hasMore: false });
  });

  it.each(['BAD_USER_INPUT', 'FIELD_NOT_DECLARED'])('%s on a read carrying a filter or sort is a refusal, its text never echoed', async (code) => {
    for (const extra of [p('where', where), p('sortProperty', sort)]) {
      refuse(code);
      const r = await call('page', `?offset=0${extra}`);
      expect(r.status).toBe(200);
      expect(r.body).toEqual({ refused: true });
    }
  });

  it('the same code without a filter or sort stays a retryable failure', async () => {
    refuse('BAD_USER_INPUT');
    expect((await call('page', '?offset=0&type=info')).body).toEqual({ failed: true });
  });

  it('another code on a filtered read stays a retryable failure', async () => {
    refuse('INTERNAL_SERVER_ERROR');
    expect((await call('page', `?offset=0${p('where', where)}`)).body).toEqual({ failed: true });
  });

  it.each(['encrypted_data_left_out', 'scope_narrowed,encrypted_data_left_out'])('carries the "memory left out" notice from degraded %s', async (degraded) => {
    mockRequest.mockImplementation(async (doc: string) =>
      doc === MEMORY_SCOPE_QUERY ? { memory: { id: MEM, urn: 'hrn:mem:acme.com:m' } } : { findNodes: { hits: [], degraded } });
    expect((await call('page', `?offset=0${p('where', where)}`)).body).toEqual({ rows: [], hasMore: false, encryptedLeftOut: true });
  });

  it('no notice for another degraded code', async () => {
    mockRequest.mockImplementation(async (doc: string) =>
      doc === MEMORY_SCOPE_QUERY ? { memory: { id: MEM, urn: 'hrn:mem:acme.com:m' } } : { findNodes: { hits: [], degraded: 'and_relaxed_to_or' } });
    expect((await call('page', `?offset=0${p('where', where)}`)).body).toEqual({ rows: [], hasMore: false });
  });
});
