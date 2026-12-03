/**
 * portal#2956: a branch with no node of its own is listed by the segment read whatever class lies below it, and the
 * segment read does not say what class that is (hrn:node:hadronmemory.com:specs:cor:api:090:05: only a segment and
 * `hasNode`). The view asks once per such branch, by prefix and with its own node types, whether anything of its class
 * is below, and drops the branch when nothing is (hrn:node:hadronmemory.com:specs:cor:dmo:020:04: `system` is the
 * instruction class, every other type is knowledge).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readSegmentsPage } from './node-children';

const MEM = 'mem-sys';
type Fx = { id: string; loc: string; nodeType: string };

const NODES: Fx[] = [
  // node-less branch holding only instructions (the seed's `boot`)
  { id: 'n-boot-coord', loc: 'boot:coordinator', nodeType: 'system' },
  // node-less branch holding a knowledge node
  { id: 'n-docs-intro', loc: 'docs:intro', nodeType: 'info' },
  // node-less branch holding both classes, on different leaves
  { id: 'n-mixed-a', loc: 'mixed:a', nodeType: 'info' },
  { id: 'n-mixed-b', loc: 'mixed:b', nodeType: 'system' },
  // node-less branch holding only chat messages (the known limit, see the last test)
  { id: 'n-chat-m1', loc: 'chat:messages:m1', nodeType: 'chat-message' },
];

function server(opts: { failPrefix?: string } = {}) {
  const request = vi.fn(async (_doc: string, vars: Record<string, unknown> = {}): Promise<unknown> => {
    if ('after' in vars && 'parentLoc' in vars) {
      const parent = vars.parentLoc as string;
      const prefix = parent === '' ? '' : `${parent}:`;
      const seen = new Map<string, boolean>();
      for (const n of NODES.filter((x) => x.loc.startsWith(prefix))) {
        const rest = n.loc.slice(prefix.length);
        seen.set(rest.split(':')[0], (seen.get(rest.split(':')[0]) ?? false) || !rest.includes(':'));
      }
      const items = [...seen].map(([segment, hasNode]) => ({ segment, hasNode, memoryId: MEM }));
      return { memoryLocSegments: { hasMore: false, endCursor: null, items } };
    }
    if (typeof vars.locPrefix === 'string') {
      if (opts.failPrefix && vars.locPrefix === opts.failPrefix) throw new Error('probe failed');
      const named = (vars.nodeTypes as string[] | null | undefined) ?? null;
      const rows = NODES.filter((n) => n.loc.startsWith(vars.locPrefix as string) && (named ? named.includes(n.nodeType) : n.nodeType !== 'system' && n.nodeType !== 'chat-message'));
      return { findNodes: { hits: rows.slice(0, 1).map((n) => ({ node: { id: n.id } })) } };
    }
    if (Array.isArray(vars.locs)) return { findNodes: { hits: [] } };
    throw new Error('unexpected read');
  });
  return { request } as unknown as Parameters<typeof readSegmentsPage>[0] & { request: typeof request };
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

const locsOf = (rows: Array<{ loc: string }>) => rows.map((r) => r.loc).sort();
const probes = (s: ReturnType<typeof server>) =>
  s.request.mock.calls.filter(([, v]) => v && typeof v.locPrefix === 'string').map(([, v]) => v as Record<string, unknown>);

describe('portal#2956: a node-less branch is listed only in a view with something of its class below it', () => {
  it('Knowledge drops a node-less branch that holds only instruction nodes', async () => {
    const page = await readSegmentsPage(server(), MEM, '', null, 'knowledge');
    expect(locsOf(page.rows)).not.toContain('boot');
  });

  it('Instructions lists that branch, and a node-less branch that holds only knowledge is not listed there', async () => {
    const page = await readSegmentsPage(server(), MEM, '', null, 'instructions');
    expect(page.rows.find((r) => r.loc === 'boot')).toMatchObject({ hasNode: false });
    expect(locsOf(page.rows)).not.toContain('docs');
  });

  it('a node-less branch with a knowledge node below it stays in Knowledge, and one holding both stays in both', async () => {
    const k = await readSegmentsPage(server(), MEM, '', null, 'knowledge');
    expect(k.rows.find((r) => r.loc === 'docs')).toMatchObject({ hasNode: false });
    expect(k.rows.find((r) => r.loc === 'mixed')).toMatchObject({ hasNode: false });
    const i = await readSegmentsPage(server(), MEM, '', null, 'instructions');
    expect(i.rows.find((r) => r.loc === 'mixed')).toMatchObject({ hasNode: false });
  });

  it('asks once per node-less branch row, by prefix, with this view’s node types', async () => {
    const k = server();
    await readSegmentsPage(k, MEM, '', null, 'knowledge');
    expect(probes(k).map((v) => v.locPrefix).sort()).toEqual(['boot:', 'chat:', 'docs:', 'mixed:']);
    // Knowledge names no type: the unqualified read
    for (const v of probes(k)) expect(v.nodeTypes ?? null).toBeNull();
    const i = server();
    await readSegmentsPage(i, MEM, '', null, 'instructions');
    expect(probes(i).map((v) => v.locPrefix).sort()).toEqual(['boot:', 'chat:', 'docs:', 'mixed:']);
    for (const v of probes(i)) expect(v.nodeTypes).toEqual(['system']);
  });

  it('issues the probes together with the page’s other probes, not one after another', async () => {
    const s = server();
    let open = 0;
    let peak = 0;
    const inner = s.request.getMockImplementation()!;
    s.request.mockImplementation(async (doc: string, vars: Record<string, unknown> = {}) => {
      if (typeof vars.locPrefix !== 'string') return inner(doc, vars);
      open += 1;
      peak = Math.max(peak, open);
      await new Promise((r) => setTimeout(r, 5));
      open -= 1;
      return inner(doc, vars);
    });
    await readSegmentsPage(s, MEM, '', null, 'knowledge');
    expect(peak).toBe(4);
  });

  it('a failed probe shows the branch rather than hiding it', async () => {
    const page = await readSegmentsPage(server({ failPrefix: 'boot:' }), MEM, '', null, 'knowledge');
    expect(page.rows.find((r) => r.loc === 'boot')).toMatchObject({ hasNode: false });
  });

  it('known limit: Knowledge’s unqualified read leaves chat-message out too, so a branch holding only chat messages is hidden there', async () => {
    // This carries over what Knowledge already does for a node-backed chat-message row (#2836, UNQUALIFIED_SEARCH_EXCLUDED_NODE_TYPES).
    // It does not mean Knowledge is "not system": hrn:node:hadronmemory.com:specs:cor:dmo:020:04 counts chat messages as knowledge. Whether the view shows them is a separate portal question.
    const k = await readSegmentsPage(server(), MEM, '', null, 'knowledge');
    expect(locsOf(k.rows)).not.toContain('chat');
  });
});
