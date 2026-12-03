/**
 * portal#2907: the memory tree joins node data for a segment page with ONE `NodeFilter.locs` read of the
 * page's node-backed locs (hadron-server#5568; hrn:node:hadronmemory.com:specs:cor:api:090:02 locs bullet,
 * Proposed), not the windowed `childrenOf` read whose window disagrees with the segment page under inheritance.
 *
 * The fake models both server reads over one fixture, as the producer does:
 *  - `memoryLocSegments`: own memory's segments first, then the inherited memory's (grouped by memory);
 *  - `findNodes`: `childrenOf` interleaves memories by loc (window), `locs` matches exact locs in scope.
 * It answers by the filter the portal sends, so the pins observe the read, not an implementation constant.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readSegmentsPage } from './node-children';
import { NODE_LOCS_QUERY } from './queries';
import { fakeFindNodesLocs } from '$lib/test/fakeFindNodesChildren';

const OWN = 'mem-own';
const SYS = 'mem-sys';

type Fx = { id: string; loc: string; memoryId: string };
const hit = (n: Fx) => ({
  node: { id: n.id, loc: n.loc, name: n.loc, description: null, nodeType: 'info', tags: [], seq: null, isRunnable: null, memoryId: n.memoryId, commentSummary: null },
});
const byLoc = (a: Fx, b: Fx) => (a.loc < b.loc ? -1 : a.loc > b.loc ? 1 : a.memoryId < b.memoryId ? -1 : 1);

function server(nodes: Fx[], opts: { failLocs?: boolean; locsRows?: (vars: Record<string, unknown>) => Fx[] } = {}) {
  const request = vi.fn(async (_doc: string, vars: Record<string, unknown> = {}) => {
    if ('after' in vars && 'parentLoc' in vars) {
      const parent = vars.parentLoc as string;
      const under = nodes.filter((n) => n.loc.startsWith(`${parent}:`));
      const items: Array<{ segment: string; hasNode: boolean; memoryId: string }> = [];
      for (const mem of [OWN, SYS]) {
        const seen = new Map<string, boolean>();
        for (const n of under.filter((x) => x.memoryId === mem).sort(byLoc)) {
          const rest = n.loc.slice(parent.length + 1);
          const seg = rest.split(':')[0];
          seen.set(seg, (seen.get(seg) ?? false) || !rest.includes(':'));
        }
        for (const [segment, hasNode] of seen) items.push({ segment, hasNode, memoryId: mem });
      }
      const start = vars.after ? Number(vars.after) : 0;
      const limit = vars.limit as number;
      const page = items.slice(start, start + limit);
      const hasMore = start + limit < items.length;
      return { memoryLocSegments: { hasMore, endCursor: hasMore ? String(start + limit) : null, items: page } };
    }
    const limit = (vars.limit as number) ?? 20;
    const offset = (vars.offset as number) ?? 0;
    if (Array.isArray(vars.locs)) {
      if (opts.failLocs) throw new Error('locs read failed');
      // The shared fake models the locs read; the scope is the viewed memory and the one it inherits.
      if (!opts.locsRows) return fakeFindNodesLocs(nodes, OWN, [OWN, SYS])(vars);
      return { findNodes: { hits: opts.locsRows(vars).slice(offset, offset + limit).map(hit) } };
    }
    if (typeof vars.childrenOf === 'string') {
      const parent = vars.childrenOf;
      const direct = nodes.filter((n) => n.loc.startsWith(`${parent}:`) && !n.loc.slice(parent.length + 1).includes(':')).sort(byLoc);
      return { findNodes: { hits: direct.slice(offset, offset + limit).map(hit) } };
    }
    throw new Error('unexpected read');
  });
  return { request } as unknown as Parameters<typeof readSegmentsPage>[0] & { request: typeof request };
}

// The node-data reads: not the segment read, and not the by-prefix probe that asks what lies below a branch (portal#2956).
const nodeReads = (c: { request: ReturnType<typeof vi.fn> }) => c.request.mock.calls.filter(([, v]) => !(v && ('parentLoc' in v || 'locPrefix' in v)));

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('portal#2907: the tree joins node data with one locs read', () => {
  it('an inherited node the childrenOf window misses renders as a node', async () => {
    // Own memory has a:n01..a:n20; the inherited memory has a:a0, which sorts FIRST by loc. The segment page
    // lists own first (n01..n20), but a window of 20 over the interleaved childrenOf read was a0,n01..n19, so
    // the earlier tree showed n20 as a node-less branch. It must now join to its node.
    const nodes: Fx[] = [
      { id: 'sys-a0', loc: 'a:a0', memoryId: SYS },
      ...Array.from({ length: 20 }, (_, i) => ({ id: `own-n${i + 1}`, loc: `a:n${String(i + 1).padStart(2, '0')}`, memoryId: OWN })),
    ];
    const c = server(nodes);
    const page = await readSegmentsPage(c, OWN, 'a', null);
    expect(page.rows).toHaveLength(20);
    const last = page.rows.find((r) => r.loc === 'a:n20')!;
    expect(last.hasNode).toBe(true);
    expect(last.id).toBe('own-n20');
    expect(page.rows.every((r) => r.hasNode)).toBe(true);
  });

  it('two memories sharing a loc: each row joins its own memory\'s node', async () => {
    const nodes: Fx[] = [
      { id: 'own-s', loc: 'a:s', memoryId: OWN },
      { id: 'sys-s', loc: 'a:s', memoryId: SYS },
    ];
    const page = await readSegmentsPage(server(nodes), OWN, 'a', null);
    expect(page.rows.map((r) => [r.memoryId, r.id, r.hasNode])).toEqual([
      [OWN, 'own-s', true],
      [SYS, 'sys-s', true],
    ]);
  });

  it('control: a segment with no node stays a branch, and a page of only branches makes no node read', async () => {
    const nodes: Fx[] = [{ id: 'deep', loc: 'a:b:c', memoryId: OWN }];
    const c = server(nodes);
    const page = await readSegmentsPage(c, OWN, 'a', null);
    expect(page.rows).toHaveLength(1);
    expect(page.rows[0]).toMatchObject({ loc: 'a:b', hasNode: false, memoryId: OWN });
    expect(page.rows[0].id).toBe(`segment:${OWN}:a:b`);
    expect(nodeReads(c)).toHaveLength(0);
  });

  it('the read sends exactly the distinct locs of the page\'s node-backed rows, in the segment read\'s scope', async () => {
    const nodes: Fx[] = [
      { id: 'own-s', loc: 'a:s', memoryId: OWN },
      { id: 'sys-s', loc: 'a:s', memoryId: SYS },
      { id: 'own-t', loc: 'a:t', memoryId: OWN },
      { id: 'branch', loc: 'a:u:deep', memoryId: OWN },
    ];
    const c = server(nodes);
    await readSegmentsPage(c, OWN, 'a', null);
    const reads = nodeReads(c);
    expect(reads).toHaveLength(1);
    const vars = reads[0][1] as Record<string, unknown>;
    expect([...(vars.locs as string[])].sort()).toEqual(['a:s', 'a:t']);
    expect(vars.memoryId).toBe(OWN);
    expect(vars.limit).toBe(200);
    expect(vars.offset).toBe(0);
    expect(vars).not.toHaveProperty('nodeTypes');
    expect(vars).not.toHaveProperty('childrenOf');
    expect((vars.locs as string[]).length).toBeLessThanOrEqual(200);
  });

  // portal#2920: the pin above reads request VARIABLES; a literal written into the document would not show there.
  // `nodeTypes` is in the document only as the variable a view may name (portal#2695), never as a value.
  it('the locs document never writes a nodeTypes value of its own', () => {
    const uses = NODE_LOCS_QUERY.match(/nodeTypes\b[^,}\n]*/g) ?? [];
    expect(uses.map((u) => u.replace(/\s+/g, ' ').trim())).toEqual(['nodeTypes: [String!]', 'nodeTypes: $nodeTypes']);
  });

  it('a full first page that leaves a wanted pair unjoined reads the next offset; a short page ends the loop', async () => {
    const nodes: Fx[] = Array.from({ length: 20 }, (_, i) => ({ id: `own-${i}`, loc: `a:k${String(i).padStart(2, '0')}`, memoryId: OWN }));
    // 200 rows of other memories' nodes first, then the page's own 20: the first read joins none of the pairs.
    const noise: Fx[] = Array.from({ length: 200 }, (_, i) => ({ id: `noise-${i}`, loc: nodes[i % 20].loc, memoryId: `other-${Math.floor(i / 20)}` }));
    const c = server(nodes, { locsRows: () => [...noise, ...nodes] });
    const page = await readSegmentsPage(c, OWN, 'a', null);
    expect(page.rows.every((r) => r.hasNode && r.id.startsWith('own-'))).toBe(true);
    expect(nodeReads(c).map(([, v]) => (v as { offset: number }).offset)).toEqual([0, 200]);
  });

  it('a full first page that joins every wanted pair makes no second read', async () => {
    const nodes: Fx[] = Array.from({ length: 20 }, (_, i) => ({ id: `own-${i}`, loc: `a:k${String(i).padStart(2, '0')}`, memoryId: OWN }));
    const noise: Fx[] = Array.from({ length: 180 }, (_, i) => ({ id: `noise-${i}`, loc: nodes[i % 20].loc, memoryId: `other-${Math.floor(i / 20)}` }));
    const c = server(nodes, { locsRows: () => [...nodes, ...noise, ...noise] });
    const page = await readSegmentsPage(c, OWN, 'a', null);
    expect(page.rows.every((r) => r.hasNode)).toBe(true);
    expect(nodeReads(c)).toHaveLength(1);
  });

  it('a failed locs read throws', async () => {
    const c = server([{ id: 'x', loc: 'a:x', memoryId: OWN }], { failLocs: true });
    await expect(readSegmentsPage(c, OWN, 'a', null)).rejects.toThrow('locs read failed');
  });

  it('a pair still missing after the last page shows as a branch and warns without naming a window or offset', async () => {
    const nodes: Fx[] = [{ id: 'x', loc: 'a:x', memoryId: OWN }];
    const c = server(nodes, { locsRows: () => [] });
    const page = await readSegmentsPage(c, OWN, 'a', null);
    expect(page.rows[0]).toMatchObject({ loc: 'a:x', hasNode: false });
    const warn = (console.warn as unknown as { mock: { calls: unknown[][] } }).mock.calls.map((a) => String(a[0])).join('\n');
    expect(warn).toContain('node-children');
    expect(warn).not.toMatch(/window|offset/i);
  });

  // portal#2920: the warning names the memory the page was read for and the two counts, and no loc from the page.
  it('the mismatch warning names the memory id and the counts, and carries no loc from the page', async () => {
    vi.mocked(console.warn).mockClear();
    const nodes: Fx[] = [{ id: 'x', loc: 'a:secret-x', memoryId: OWN }, { id: 'y', loc: 'a:secret-y', memoryId: OWN }];
    await readSegmentsPage(server(nodes, { locsRows: () => [] }), OWN, 'a', null);
    const lines = (console.warn as unknown as { mock: { calls: unknown[][] } }).mock.calls.map((a) => String(a[0]));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(`memory ${OWN}`);
    expect(lines[0]).toContain('2 of 2 node-backed segments');
    expect(lines[0]).not.toContain('secret');
  });

  it('the result carries no node-window cursor', async () => {
    const page = await readSegmentsPage(server([{ id: 'x', loc: 'a:x', memoryId: OWN }]), OWN, 'a', null);
    expect(page).not.toHaveProperty('nodeConsumed');
  });
});
