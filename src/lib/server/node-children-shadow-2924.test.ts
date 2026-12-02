/**
 * portal#2924: an inherited node whose loc is also held by a node of the viewed memory (the own node shadows
 * it) is ONE row at that loc, joined to the node that wins. The segment read still lists the shadowed memory's
 * segment with a node, but the `locs` read never returns an overridden base node
 * (hrn:node:hadronmemory.com:specs:cor:api:090:02, locs bullet), so the shadowed segment had no joined node
 * and rendered as a node-less branch beside the real row. The fake here models that: the `locs` read answers
 * one node per loc, the nearest memory's, while the segment read answers for every memory.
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
  const request = vi.fn(async (_doc: string, vars: Record<string, unknown> = {}) => {
    if ('after' in vars && 'parentLoc' in vars) {
      const parent = vars.parentLoc as string;
      const under = nodes.filter((n) => (parent === '' ? true : n.loc.startsWith(`${parent}:`)));
      const items: Array<{ segment: string; hasNode: boolean; memoryId: string }> = [];
      for (const mem of ORDER) {
        const seen = new Map<string, boolean>();
        for (const n of under.filter((x) => x.memoryId === mem).sort((a, b) => (a.loc < b.loc ? -1 : 1))) {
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
      // One node per loc: the nearest memory's. An overridden base node never comes back.
      const winners = new Map<string, Fx>();
      for (const mem of ORDER) for (const n of nodes) if (n.memoryId === mem && wanted.has(n.loc) && !winners.has(n.loc)) winners.set(n.loc, n);
      return { findNodes: { hits: [...winners.values()].map(hit) } };
    }
    throw new Error('unexpected read');
  });
  return { request } as unknown as Parameters<typeof readSegmentsPage>[0] & { request: typeof request };
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('portal#2924: a shadowed inherited node is one row, joined to the node that wins', () => {
  it('an inherited node and an own node at one loc make ONE row, joined to the own node', async () => {
    const nodes: Fx[] = [
      { id: 'own-s', loc: 'a:s', memoryId: OWN },
      { id: 'sys-s', loc: 'a:s', memoryId: SYS },
    ];
    const page = await readSegmentsPage(server(nodes), OWN, 'a', null);
    expect(page.rows.map((r) => [r.memoryId, r.id, r.hasNode])).toEqual([[OWN, 'own-s', true]]);
    expect(page.rows.some((r) => r.hasNode === false)).toBe(false);
  });

  it('a shadowed segment is not logged as a locs mismatch, a genuinely lost one is', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await readSegmentsPage(server([{ id: 'own-s', loc: 'a:s', memoryId: OWN }, { id: 'sys-s', loc: 'a:s', memoryId: SYS }]), OWN, 'a', null);
    expect(warn).not.toHaveBeenCalled();
    const c = server([{ id: 'sys-s', loc: 'a:s', memoryId: SYS }]);
    const original = c.request.getMockImplementation()!;
    c.request.mockImplementation(async (doc: string, vars: Record<string, unknown> = {}) =>
      Array.isArray(vars.locs) ? { findNodes: { hits: [] } } : original(doc, vars));
    await readSegmentsPage(c, OWN, 'a', null);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('the page names the memory it folded and the row it folded it into, so that memory\'s children stay reachable below it', async () => {
    const nodes: Fx[] = [
      { id: 'own-s', loc: 'a:s', memoryId: OWN },
      { id: 'sys-s', loc: 'a:s', memoryId: SYS },
    ];
    const page = await readSegmentsPage(server(nodes), OWN, 'a', null);
    expect(page.shadows).toEqual([{ loc: 'a:s', memoryId: SYS, into: OWN }]);
    expect(page.rows[0]).not.toHaveProperty('shadowed');
  });

  // The segment read pages 20 at a time, the viewed memory's own segments first. A shadowed inherited segment
  // therefore lands on a LATER page than the own node that shadows it, and the fold must not need them together.
  it('a shadowed segment on a later page than its winner is folded there, and named', async () => {
    const own: Fx[] = Array.from({ length: 25 }, (_, i) => ({ id: `own-${i}`, loc: `a:s${String(i).padStart(2, '0')}`, memoryId: OWN }));
    const nodes: Fx[] = [...own, { id: 'sys-s03', loc: 'a:s03', memoryId: SYS }, { id: 'sys-only', loc: 'a:zz', memoryId: SYS }];
    const c = server(nodes);
    const first = await readSegmentsPage(c, OWN, 'a', null);
    expect(first.rows).toHaveLength(20);
    expect(first.hasMore).toBe(true);
    expect(first.shadows).toEqual([]);
    const second = await readSegmentsPage(c, OWN, 'a', first.endCursor);
    expect(second.rows.map((r) => [r.loc, r.memoryId, r.hasNode])).toEqual([
      ['a:s20', OWN, true], ['a:s21', OWN, true], ['a:s22', OWN, true], ['a:s23', OWN, true], ['a:s24', OWN, true],
      ['a:zz', SYS, true],
    ]);
    expect(second.shadows).toEqual([{ loc: 'a:s03', memoryId: SYS, into: OWN }]);
  });

  it('a segment whose winner is read from another page does not make the locs read page on and on', async () => {
    const own: Fx[] = Array.from({ length: 25 }, (_, i) => ({ id: `own-${i}`, loc: `a:s${String(i).padStart(2, '0')}`, memoryId: OWN }));
    const c = server([...own, { id: 'sys-s03', loc: 'a:s03', memoryId: SYS }]);
    const first = await readSegmentsPage(c, OWN, 'a', null);
    await readSegmentsPage(c, OWN, 'a', first.endCursor);
    const locReads = c.request.mock.calls.filter(([, v]) => v && Array.isArray((v as { locs?: unknown }).locs));
    expect(locReads).toHaveLength(2);
  });

  it('control: an inherited node with no own node at its loc is still the inherited node', async () => {
    const nodes: Fx[] = [{ id: 'sys-t', loc: 'a:t', memoryId: SYS }];
    const page = await readSegmentsPage(server(nodes), OWN, 'a', null);
    expect(page.rows.map((r) => [r.memoryId, r.id, r.hasNode])).toEqual([[SYS, 'sys-t', true]]);
    expect(page.shadows).toEqual([]);
  });

  it('two inherited memories both shadowed by the own node are both folded into the one row', async () => {
    const nodes: Fx[] = [
      { id: 'own-s', loc: 'a:s', memoryId: OWN },
      { id: 'mid-s', loc: 'a:s', memoryId: MID },
      { id: 'sys-s', loc: 'a:s', memoryId: SYS },
    ];
    const page = await readSegmentsPage(server(nodes), OWN, 'a', null);
    expect(page.rows).toHaveLength(1);
    expect(page.rows[0]).toMatchObject({ id: 'own-s', memoryId: OWN });
    expect([...page.shadows].sort((x, y) => (x.memoryId < y.memoryId ? -1 : 1))).toEqual([
      { loc: 'a:s', memoryId: MID, into: OWN },
      { loc: 'a:s', memoryId: SYS, into: OWN },
    ]);
  });

  it('a middle memory\'s node shadowing the base one is the row when the viewed memory holds none', async () => {
    const nodes: Fx[] = [
      { id: 'mid-s', loc: 'a:s', memoryId: MID },
      { id: 'sys-s', loc: 'a:s', memoryId: SYS },
    ];
    const page = await readSegmentsPage(server(nodes), OWN, 'a', null);
    expect(page.rows.map((r) => [r.memoryId, r.id, r.hasNode])).toEqual([[MID, 'mid-s', true]]);
    expect(page.shadows).toEqual([{ loc: 'a:s', memoryId: SYS, into: MID }]);
  });

  it('other rows on the page are untouched, and a node-less branch at the same loc as a node stays its own row', async () => {
    const nodes: Fx[] = [
      { id: 'own-s', loc: 'a:s', memoryId: OWN },
      { id: 'sys-s', loc: 'a:s', memoryId: SYS },
      { id: 'own-t', loc: 'a:t', memoryId: OWN },
      { id: 'sys-deep', loc: 'a:t:deep', memoryId: SYS },
    ];
    const page = await readSegmentsPage(server(nodes), OWN, 'a', null);
    // a:s is one row. a:t has the own node and the inherited memory's BRANCH (a segment with nodes only below it):
    // that is the shared-segment case of #2921, two rows, not this fix's concern.
    expect(page.rows.map((r) => [r.loc, r.memoryId, r.hasNode])).toEqual([
      ['a:s', OWN, true],
      ['a:t', OWN, true],
      ['a:t', SYS, false],
    ]);
  });

  it('a node-backed segment the locs read genuinely lost, with no node at its loc, is still shown as a branch', async () => {
    const nodes: Fx[] = [{ id: 'sys-s', loc: 'a:s', memoryId: SYS }];
    const c = server(nodes);
    const original = c.request.getMockImplementation()!;
    c.request.mockImplementation(async (doc: string, vars: Record<string, unknown> = {}) =>
      Array.isArray(vars.locs) ? { findNodes: { hits: [] } } : original(doc, vars));
    const page = await readSegmentsPage(c, OWN, 'a', null);
    expect(page.rows.map((r) => [r.memoryId, r.hasNode])).toEqual([[SYS, false]]);
  });
});
