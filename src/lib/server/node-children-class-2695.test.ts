/**
 * portal#2695: the tree reads a memory in one of two views. The fake models the server's two reads over one
 * fixture, and answers a `locs` read by the `nodeTypes` the portal sends: with none named it leaves out system and
 * chat-message nodes (hrn:node:hadronmemory.com:specs:cor:api:090:02); naming `system` returns only those. The
 * segment read lists every type but comment (hrn:node:hadronmemory.com:specs:cor:api:090:05, #5639), so a system node has a segment with hasNode.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readSegmentsPage } from './node-children';

const MEM = 'mem-sys';
type Fx = { id: string; loc: string; nodeType: string };

const NODES: Fx[] = [
  { id: 'n-conv', loc: 'conversations', nodeType: 'system' },
  { id: 'n-conv-setup', loc: 'conversations:setup', nodeType: 'system' },
  { id: 'n-notes', loc: 'notes', nodeType: 'info' },
  { id: 'n-notes-a', loc: 'notes:a', nodeType: 'info' },
  { id: 'n-chat', loc: 'chat', nodeType: 'chat-message' },
  // a branch with no node of its own, holding a system node
  { id: 'n-boot-src', loc: 'boot:source', nodeType: 'system' },
  // mixed classes along one branch, both directions
  { id: 'n-guides', loc: 'guides', nodeType: 'info' },
  { id: 'n-guides-setup', loc: 'guides:setup', nodeType: 'system' },
  { id: 'n-rules', loc: 'rules', nodeType: 'system' },
  { id: 'n-rules-x', loc: 'rules:x', nodeType: 'info' },
];

function server() {
  const request = vi.fn(async (_doc: string, vars: Record<string, unknown> = {}): Promise<unknown> => {
    if ('after' in vars && 'parentLoc' in vars) {
      const parent = vars.parentLoc as string;
      const prefix = parent === '' ? '' : `${parent}:`;
      const seen = new Map<string, boolean>();
      for (const n of NODES.filter((x) => x.loc.startsWith(prefix))) {
        const rest = n.loc.slice(prefix.length);
        const seg = rest.split(':')[0];
        seen.set(seg, (seen.get(seg) ?? false) || !rest.includes(':'));
      }
      const items = [...seen].map(([segment, hasNode]) => ({ segment, hasNode, memoryId: MEM }));
      return { memoryLocSegments: { hasMore: false, endCursor: null, items } };
    }
    if (typeof vars.locPrefix === 'string') {
      const named = (vars.nodeTypes as string[] | null | undefined) ?? null;
      const rows = NODES.filter((n) => n.loc.startsWith(vars.locPrefix as string) && (named ? named.includes(n.nodeType) : n.nodeType !== 'system' && n.nodeType !== 'chat-message'));
      return { findNodes: { hits: rows.slice(0, 1).map((n) => ({ node: { id: n.id } })) } };
    }
    if (Array.isArray(vars.locs)) {
      const wanted = new Set(vars.locs as string[]);
      const named = (vars.nodeTypes as string[] | null | undefined) ?? null;
      const rows = NODES.filter((n) => wanted.has(n.loc) && (named ? named.includes(n.nodeType) : n.nodeType !== 'system' && n.nodeType !== 'chat-message'));
      return {
        findNodes: {
          hits: rows.map((n) => ({
            node: { id: n.id, loc: n.loc, name: n.loc, description: null, nodeType: n.nodeType, tags: [], seq: null, isRunnable: null, memoryId: MEM, commentSummary: null },
          })),
        },
      };
    }
    throw new Error('unexpected read');
  });
  return { request } as unknown as Parameters<typeof readSegmentsPage>[0] & { request: typeof request };
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

const locsOf = (rows: Array<{ loc: string }>) => rows.map((r) => r.loc).sort();

describe('portal#2695: the tree in the Knowledge and Instructions views', () => {
  it('Instructions lists the instruction nodes and the branches that may hold them, and no knowledge node', async () => {
    const page = await readSegmentsPage(server(), MEM, '', null, 'instructions');
    expect(locsOf(page.rows)).toEqual(['boot', 'conversations', 'guides', 'rules']);
    expect(page.rows.find((r) => r.loc === 'conversations')).toMatchObject({ hasNode: true, nodeType: 'system' });
    // a branch with no node of its own is a folder in either view
    expect(page.rows.find((r) => r.loc === 'boot')).toMatchObject({ hasNode: false });
  });

  it('a knowledge node with instructions below it stays in Instructions as a folder, and the other way round', async () => {
    const i = await readSegmentsPage(server(), MEM, '', null, 'instructions');
    // `notes` has knowledge only below it: not listed. `guides` (info) holds an instruction: a folder, not a node.
    expect(locsOf(i.rows)).not.toContain('notes');
    expect(i.rows.find((r) => r.loc === 'guides')).toMatchObject({ hasNode: false });
    const k = await readSegmentsPage(server(), MEM, '', null, 'knowledge');
    // `rules` is an instruction holding knowledge: a folder in Knowledge; `conversations` has none below: gone.
    expect(k.rows.find((r) => r.loc === 'rules')).toMatchObject({ hasNode: false });
    expect(locsOf(k.rows)).not.toContain('conversations');
  });

  it('Knowledge lists the knowledge nodes and none of the instruction nodes, not even as a node-less branch', async () => {
    const page = await readSegmentsPage(server(), MEM, '', null, 'knowledge');
    const locs = locsOf(page.rows);
    expect(locs).not.toContain('conversations');
    expect(locs).toContain('notes');
    expect(page.rows.find((r) => r.loc === 'notes')).toMatchObject({ hasNode: true, nodeType: 'info' });
  });

  it('Instructions names the system type on the locs read; Knowledge names none on the first read', async () => {
    const i = server();
    await readSegmentsPage(i, MEM, '', null, 'instructions');
    const iLocs = i.request.mock.calls.filter(([, v]) => v && Array.isArray(v.locs)) as Array<[string, Record<string, unknown>]>;
    expect(iLocs.length).toBeGreaterThan(0);
    for (const [, v] of iLocs) expect(v.nodeTypes).toEqual(['system']);
    const k = server();
    await readSegmentsPage(k, MEM, '', null, 'knowledge');
    const first = k.request.mock.calls.find(([, v]) => v && Array.isArray(v.locs))! as [string, Record<string, unknown>];
    expect(first[1].nodeTypes ?? null).toBeNull();
  });

  it('is Knowledge when no view is named (the reads as they were)', async () => {
    const page = await readSegmentsPage(server(), MEM, '', null);
    expect(locsOf(page.rows)).not.toContain('conversations');
  });

  it('a node typed chat-message is neither listed as a node in Instructions nor lost from Knowledge as a branch', async () => {
    const i = await readSegmentsPage(server(), MEM, '', null, 'instructions');
    expect(locsOf(i.rows)).not.toContain('chat');
    // Knowledge keeps the old behaviour for a type it cannot name: a branch with no node, and the logged mismatch
    const k = await readSegmentsPage(server(), MEM, '', null, 'knowledge');
    expect(k.rows.find((r) => r.loc === 'chat')).toMatchObject({ hasNode: false });
  });
});
