/**
 * portal#2924: an inherited node whose loc is also held by a node of the viewed memory (the own node shadows
 * it) is ONE row at that loc, joined to the node that wins.
 *
 * The fake models the server's two reads from their source (hadron-server `memoryLocSegments.ts`, `findNodes`
 * `locs`, #5556), not from what the portal would like them to say:
 *  - the segment read drops an overridden inherited node from `has_node` ("not an overridden inherited node"),
 *    but the segment still exists while that memory has nodes BELOW the loc, and then it is `hasNode: false`;
 *    with nothing below there is no segment at all. Own memory's segments come first, then each inherited one.
 *  - the `locs` read answers one node per loc, the nearest memory's: an overridden base node never comes back.
 * So the shadowed segment of the real answer is a NODE-LESS inherited branch beside the own node's row.
 * hrn:node:hadronmemory.com:specs:cor:dmo:050:14: the own node replaces the inherited one at that loc.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readSegmentsPage } from './node-children';

const OWN = 'mem-own';
const MID = 'mem-mid';
const SYS = 'mem-sys';
const ORDER = [OWN, MID, SYS]; // nearest first

type Fx = { id: string; loc: string; memoryId: string };
const hit = (n: Fx) => ({
  node: { id: n.id, loc: n.loc, name: n.loc, description: null, nodeType: 'info', tags: [], seq: null, isRunnable: null, memoryId: n.memoryId, commentSummary: null },
});

function server(nodes: Fx[]) {
  // A node is overridden when a nearer memory holds a node at the same loc.
  const overridden = (n: Fx) => ORDER.slice(0, ORDER.indexOf(n.memoryId)).some((m) => nodes.some((x) => x.memoryId === m && x.loc === n.loc));
  const request = vi.fn(async (_doc: string, vars: Record<string, unknown> = {}) => {
    if ('after' in vars && 'parentLoc' in vars) {
      const parent = vars.parentLoc as string;
      const items: Array<{ segment: string; hasNode: boolean; memoryId: string }> = [];
      for (const mem of ORDER) {
        const seen = new Map<string, boolean>();
        for (const n of nodes.filter((x) => x.memoryId === mem && (parent === '' || x.loc.startsWith(`${parent}:`))).sort((a, b) => (a.loc < b.loc ? -1 : 1))) {
          if (overridden(n)) continue; // an overridden node is not eligible: it makes no segment and no has_node
          const rest = parent === '' ? n.loc : n.loc.slice(parent.length + 1);
          const seg = rest.split(':')[0];
          seen.set(seg, (seen.get(seg) ?? false) || !rest.includes(':'));
        }
        for (const [segment, hasNode] of seen) items.push({ segment, hasNode, memoryId: mem });
      }
      const start = vars.after ? Number(vars.after) : 0;
      const limit = vars.limit as number;
      const hasMore = start + limit < items.length;
      return { memoryLocSegments: { hasMore, endCursor: hasMore ? String(start + limit) : null, items: items.slice(start, start + limit) } };
    }
    if (Array.isArray(vars.locs)) {
      const wanted = new Set(vars.locs as string[]);
      const winners = new Map<string, Fx>();
      for (const mem of ORDER) for (const n of nodes) if (n.memoryId === mem && wanted.has(n.loc) && !winners.has(n.loc)) winners.set(n.loc, n);
      return { findNodes: { hits: [...winners.values()].map(hit) } };
    }
    // portal#2956's probe of a node-less branch: is anything below the prefix?
    if (typeof vars.locPrefix === 'string') {
      const below = nodes.filter((n) => n.loc.startsWith(vars.locPrefix as string));
      return { findNodes: { hits: below.slice(0, 1).map(hit) } };
    }
    throw new Error('unexpected read');
  });
  return { request } as unknown as Parameters<typeof readSegmentsPage>[0] & { request: typeof request };
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

const shape = (rows: Array<{ loc: string; memoryId: string; hasNode: boolean }>) => rows.map((r) => [r.loc, r.memoryId, r.hasNode]);

describe('portal#2924: a shadowed inherited node is one row, joined to the node that wins', () => {
  // The base's node at a:s is overridden, and the base has a node BELOW it: its segment is a node-less branch.
  const shadowed = (): Fx[] => [
    { id: 'own-s', loc: 'a:s', memoryId: OWN },
    { id: 'sys-s', loc: 'a:s', memoryId: SYS },
    { id: 'sys-kid', loc: 'a:s:kid', memoryId: SYS },
  ];

  it('the shadowed memory\'s node-less branch beside the own node is folded: ONE row, joined to the own node', async () => {
    const page = await readSegmentsPage(server(shadowed()), OWN, 'a', null);
    expect(shape(page.rows)).toEqual([['a:s', OWN, true]]);
    expect(page.rows[0].id).toBe('own-s');
  });

  it('the page names the memory it folded and the row it folded it into, so that memory\'s children stay reachable below it', async () => {
    const page = await readSegmentsPage(server(shadowed()), OWN, 'a', null);
    expect(page.shadows).toEqual([{ loc: 'a:s', memoryId: SYS, into: OWN }]);
    expect(page.rows[0]).not.toHaveProperty('shadowed');
  });

  it('control: an overridden base node with nothing below it makes no segment at all, so there is nothing to fold', async () => {
    const page = await readSegmentsPage(server([{ id: 'own-s', loc: 'a:s', memoryId: OWN }, { id: 'sys-s', loc: 'a:s', memoryId: SYS }]), OWN, 'a', null);
    expect(shape(page.rows)).toEqual([['a:s', OWN, true]]);
    expect(page.shadows).toEqual([]);
  });

  it('control: an inherited node with no own node at its loc is still the inherited node', async () => {
    const page = await readSegmentsPage(server([{ id: 'sys-t', loc: 'a:t', memoryId: SYS }]), OWN, 'a', null);
    expect(shape(page.rows)).toEqual([['a:t', SYS, true]]);
    expect(page.shadows).toEqual([]);
  });

  // The segment read pages 20 at a time, the viewed memory's own segments first. A shadowed inherited segment
  // therefore lands on a LATER page than the own node that shadows it, and the fold must not need them together.
  it('a shadowed segment on a later page than its winner is folded there, and named', async () => {
    const own: Fx[] = Array.from({ length: 25 }, (_, i) => ({ id: `own-${i}`, loc: `a:s${String(i).padStart(2, '0')}`, memoryId: OWN }));
    const nodes: Fx[] = [
      ...own,
      { id: 'sys-s03', loc: 'a:s03', memoryId: SYS }, { id: 'sys-s03-kid', loc: 'a:s03:kid', memoryId: SYS },
      { id: 'sys-only', loc: 'a:zz', memoryId: SYS },
    ];
    const c = server(nodes);
    const first = await readSegmentsPage(c, OWN, 'a', null);
    expect(first.rows).toHaveLength(20);
    expect(first.hasMore).toBe(true);
    expect(first.shadows).toEqual([]);
    const second = await readSegmentsPage(c, OWN, 'a', first.endCursor);
    expect(shape(second.rows)).toEqual([
      ['a:s20', OWN, true], ['a:s21', OWN, true], ['a:s22', OWN, true], ['a:s23', OWN, true], ['a:s24', OWN, true],
      ['a:zz', SYS, true],
    ]);
    expect(second.shadows).toEqual([{ loc: 'a:s03', memoryId: SYS, into: OWN }]);
  });

  // A middle memory wins at a loc, the viewed memory holds nothing there, and the middle memory's own segments fill an
  // earlier page: the page that carries the base's shadowed segment lists no segment of the winner's memory at all.
  it('a shadowed segment is folded into a middle memory\'s node even when that memory is not on this page', async () => {
    const mid: Fx[] = Array.from({ length: 20 }, (_, i) => ({ id: `mid-${i}`, loc: `a:m${String(i).padStart(2, '0')}`, memoryId: MID }));
    const nodes: Fx[] = [...mid, { id: 'sys-m03', loc: 'a:m03', memoryId: SYS }, { id: 'sys-m03-kid', loc: 'a:m03:kid', memoryId: SYS }];
    const c = server(nodes);
    const first = await readSegmentsPage(c, OWN, 'a', null);
    expect(first.rows).toHaveLength(20);
    const second = await readSegmentsPage(c, OWN, 'a', first.endCursor);
    expect(second.rows).toEqual([]);
    expect(second.shadows).toEqual([{ loc: 'a:m03', memoryId: SYS, into: MID }]);
  });

  // The segment read cannot tell a nearer inherited branch from a farther one, so a branch whose loc another memory's
  // node won is merged into that row, nearer or not: one row, both memories' children under it.
  it('an inherited branch beside a farther inherited memory\'s node is merged into that node\'s row', async () => {
    const page = await readSegmentsPage(server([
      { id: 'mid-d', loc: 'a:t:deep', memoryId: MID },
      { id: 'sys-t', loc: 'a:t', memoryId: SYS },
    ]), OWN, 'a', null);
    expect(shape(page.rows)).toEqual([['a:t', SYS, true]]);
    expect(page.shadows).toEqual([{ loc: 'a:t', memoryId: MID, into: SYS }]);
  });

  it('two inherited memories both shadowed by the own node are both folded into the one row', async () => {
    const page = await readSegmentsPage(server([
      { id: 'own-s', loc: 'a:s', memoryId: OWN },
      { id: 'mid-s', loc: 'a:s', memoryId: MID }, { id: 'mid-kid', loc: 'a:s:kid', memoryId: MID },
      { id: 'sys-s', loc: 'a:s', memoryId: SYS }, { id: 'sys-kid', loc: 'a:s:other', memoryId: SYS },
    ]), OWN, 'a', null);
    expect(shape(page.rows)).toEqual([['a:s', OWN, true]]);
    expect([...page.shadows].sort((x, y) => (x.memoryId < y.memoryId ? -1 : 1))).toEqual([
      { loc: 'a:s', memoryId: MID, into: OWN },
      { loc: 'a:s', memoryId: SYS, into: OWN },
    ]);
  });

  it('a middle memory\'s node shadowing the base one is the row when the viewed memory holds none', async () => {
    const page = await readSegmentsPage(server([
      { id: 'mid-s', loc: 'a:s', memoryId: MID },
      { id: 'sys-s', loc: 'a:s', memoryId: SYS }, { id: 'sys-kid', loc: 'a:s:kid', memoryId: SYS },
    ]), OWN, 'a', null);
    expect(shape(page.rows)).toEqual([['a:s', MID, true]]);
    expect(page.shadows).toEqual([{ loc: 'a:s', memoryId: SYS, into: MID }]);
  });

  it('a shadowed segment is not logged as a locs mismatch, a genuinely lost one is', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await readSegmentsPage(server(shadowed()), OWN, 'a', null);
    expect(warn).not.toHaveBeenCalled();
    const c = server([{ id: 'sys-s', loc: 'a:s', memoryId: SYS }]);
    const original = c.request.getMockImplementation()!;
    c.request.mockImplementation(async (doc: string, vars: Record<string, unknown> = {}) =>
      Array.isArray(vars.locs) ? { findNodes: { hits: [] } } : original(doc, vars));
    await readSegmentsPage(c, OWN, 'a', null);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('a node-backed segment the locs read lost, with no node at its loc anywhere, is still shown as a branch', async () => {
    const c = server([{ id: 'sys-s', loc: 'a:s', memoryId: SYS }]);
    const original = c.request.getMockImplementation()!;
    c.request.mockImplementation(async (doc: string, vars: Record<string, unknown> = {}) =>
      Array.isArray(vars.locs) ? { findNodes: { hits: [] } } : original(doc, vars));
    const page = await readSegmentsPage(c, OWN, 'a', null);
    expect(shape(page.rows)).toEqual([['a:s', SYS, false]]);
  });

  // portal#2921: a segment both memories contribute with NO node at the loc itself is two rows, one per memory.
  it('control: a shared segment no memory holds a node at stays two rows, and asks the locs read nothing', async () => {
    const c = server([{ id: 'own-d', loc: 'a:t:deep', memoryId: OWN }, { id: 'sys-d', loc: 'a:t:other', memoryId: SYS }]);
    const page = await readSegmentsPage(c, OWN, 'a', null);
    expect(shape(page.rows)).toEqual([['a:t', OWN, false], ['a:t', SYS, false]]);
    expect(page.shadows).toEqual([]);
  });

  // The converse: the own memory has only descendants below the loc, a farther memory holds the NODE there. The own
  // branch is nearer, not shadowed, and is never folded into a farther memory's row.
  it('an own branch is never folded into a farther memory\'s node: two rows', async () => {
    const page = await readSegmentsPage(server([{ id: 'own-d', loc: 'a:t:deep', memoryId: OWN }, { id: 'sys-t', loc: 'a:t', memoryId: SYS }]), OWN, 'a', null);
    expect(shape(page.rows)).toEqual([['a:t', OWN, false], ['a:t', SYS, true]]);
    expect(page.shadows).toEqual([]);
  });

  it('only an inherited branch is asked about: an own branch is never folded, and a page of own branches reads no nodes', async () => {
    const c = server([{ id: 'own-d', loc: 'a:t:deep', memoryId: OWN }]);
    await readSegmentsPage(c, OWN, 'a', null);
    expect(c.request.mock.calls.filter(([, v]) => v && Array.isArray((v as { locs?: unknown }).locs))).toHaveLength(0);
  });
});
