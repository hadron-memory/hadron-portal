import type { gqlClient } from '$lib/server/api';
import { LOC_SEGMENTS_QUERY, NODE_CHILDREN_QUERY, NODE_LOCS_QUERY } from '$lib/server/queries';
import type { MemoryNode } from '$lib/types';

/**
 * portal#1656: one page of a loc's direct children, read with `childrenOf`
 * (hadron-server#2832; `""` is the top level).
 *
 * The page is 20 (hrn:node:hadronmemory.com:specs:cor:api:120:04: a client asks for no more unless its user
 * did). `findNodes` says nothing about whether more rows exist (`total` is null
 * on this filter, and there is no `hasMore`), so the page is asked as 21 and a
 * 21st row is the only evidence of more. It is never shown. A page of exactly
 * 20 is complete.
 *
 * No sort is sent: the rows come in the server's sibling order (hrn:node:hadronmemory.com:specs:cor:dmo:020:01,
 * positioned first, then by loc), and callers must not re-sort them.
 *
 * Throws on a failed read; each caller decides what a failure means for it.
 */
export const CHILDREN_PAGE_SIZE = 20;

export type ChildRow = Pick<MemoryNode, 'id' | 'loc' | 'name' | 'description' | 'nodeType' | 'tags' | 'seq' | 'isRunnable' | 'openThreads' | 'memoryId'>;
type ChildHit = Omit<ChildRow, 'openThreads'> & { commentSummary: { openThreads: number } | null };

export async function readChildrenPage(
  client: ReturnType<typeof gqlClient>,
  memoryId: string,
  parentLoc: string,
  offset: number,
): Promise<{ children: ChildRow[]; hasMore: boolean }> {
  const d = await client.request<{ findNodes: { hits: Array<{ node: ChildHit }> } }>(NODE_CHILDREN_QUERY, {
    memoryId,
    childrenOf: parentLoc,
    limit: CHILDREN_PAGE_SIZE + 1,
    offset,
  });
  const rows = d.findNodes.hits.map(({ node: { commentSummary, ...n } }) => ({ ...n, openThreads: commentSummary?.openThreads ?? 0 }));
  return { children: rows.slice(0, CHILDREN_PAGE_SIZE), hasMore: rows.length > CHILDREN_PAGE_SIZE };
}

/**
 * portal#2685: one page of the memory tree under `parentLoc`, read from `memoryLocSegments`
 * (hrn:node:hadronmemory.com:specs:cor:api:090:05) so a branch with no node of its own is listed too.
 *
 * Rows keep the server's sibling order (hrn:node:hadronmemory.com:specs:cor:dmo:020:01); nothing here sorts.
 * Paging follows the server's cursor (`after`), so a parent with more branches than one page loads the rest.
 *
 * portal#2907: the node data for the page's `hasNode` segments is ONE `NodeFilter.locs` read of exactly their
 * distinct locs (hrn:node:hadronmemory.com:specs:cor:api:090:02, locs bullet), in the same memory scope the
 * segment read used, joined on (memoryId, loc). The earlier windowed `childrenOf` read could disagree with
 * the segment page under inheritance and show a node as a branch. The filter sets no order and no total and
 * one loc can match a node in several memories, so the read advances `offset` until every wanted pair is
 * joined or a page comes back short; normally that is one request. A failed read throws. A pair still
 * missing after the last page is shown as a branch without a node rather than dropped, and logged.
 * No node-type filter is added on either read.
 */
/**
 * `shadowed` (portal#2924): the memories whose node at this row's loc the row's own node replaced (the nearest
 * memory's node wins, hrn:node:hadronmemory.com:specs:cor:dmo:050:14). Their segments are folded into this one row, so the row's folder keeps their
 * children. It is data for the folder, never shown.
 */
export type TreeRow = ChildRow & { hasNode: boolean; shadowed?: string[] };

/** The server's cap on `NodeFilter.locs` entries and on a findNodes page. */
const LOCS_PAGE = 200;

export async function readSegmentsPage(
  client: ReturnType<typeof gqlClient>,
  memoryId: string,
  parentLoc: string,
  after: string | null,
): Promise<{ rows: TreeRow[]; hasMore: boolean; endCursor: string | null }> {
  const d = await client.request<{
    memoryLocSegments: { hasMore: boolean; endCursor: string | null; items: Array<{ segment: string; hasNode: boolean; memoryId: string }> };
  }>(LOC_SEGMENTS_QUERY, { memoryId, parentLoc, limit: CHILDREN_PAGE_SIZE, after });
  const page = d.memoryLocSegments;
  const locOf = (segment: string) => (parentLoc === '' ? segment : `${parentLoc}:${segment}`);
  const key = (memory: string, loc: string) => `${memory}\u0000${loc}`;
  const wanted = new Set(page.items.filter((i) => i.hasNode).map((i) => key(i.memoryId, locOf(i.segment))));
  const locs = [...new Set(page.items.filter((i) => i.hasNode).map((i) => locOf(i.segment)))];
  const nodes = new Map<string, ChildRow>();
  if (locs.length > 0) {
    for (let offset = 0; ; offset += LOCS_PAGE) {
      const c = await client.request<{ findNodes: { hits: Array<{ node: ChildHit }> } }>(NODE_LOCS_QUERY, {
        memoryId,
        locs,
        limit: LOCS_PAGE,
        offset,
      });
      for (const { node: { commentSummary, ...n } } of c.findNodes.hits) {
        const k = key(n.memoryId, n.loc);
        if (wanted.has(k)) nodes.set(k, { ...n, openThreads: commentSummary?.openThreads ?? 0 });
      }
      if (c.findNodes.hits.length < LOCS_PAGE || [...wanted].every((k) => nodes.has(k))) break;
    }
    // A shadowed segment is not a mismatch: the locs read never returns an overridden base node, and another
    // row at the same loc is joined (portal#2924). Only a pair with nothing joined at its loc is one.
    const joinedLocs = new Set([...nodes.values()].map((n) => n.loc));
    const missing = [...wanted].filter((k) => !nodes.has(k) && !joinedLocs.has(k.slice(k.indexOf('\u0000') + 1))).length;
    if (missing > 0) {
      console.warn(`[node-children] memoryLocSegments/locs mismatch under "${parentLoc}": ${missing} of ${wanted.size} node-backed segments had no node in the locs read`);
    }
  }
  const rows: TreeRow[] = page.items.map((i) => {
    const loc = locOf(i.segment);
    const node = i.hasNode ? nodes.get(key(i.memoryId, loc)) : undefined;
    if (node) return { ...node, hasNode: true };
    // A branch with no node of its own: the id is a stable key for the row, never a node id.
    return {
      id: `segment:${i.memoryId}:${loc}`, loc, name: i.segment, description: null, nodeType: '', tags: [], seq: null,
      isRunnable: null, openThreads: 0, memoryId: i.memoryId, hasNode: false,
    } as TreeRow;
  });
  // portal#2924: an inherited node the viewed memory (or a nearer one) overrides is ONE row at its loc, joined to
  // the node that wins. Its own segment has a node but no join, because the locs read never returns an
  // overridden base node, so it would render as a node-less branch beside the real row. Fold it in and name the
  // memory on the winner, so the winner's folder keeps that memory's children. A segment with no node
  // (`hasNode` false) is not a shadow: a branch beside a node at one loc is the shared segment of #2921.
  const winners = new Map<string, TreeRow>();
  for (const r of rows) if (r.hasNode && !winners.has(r.loc)) winners.set(r.loc, r);
  const folded = new Set<number>();
  page.items.forEach((i, idx) => {
    if (!i.hasNode || rows[idx].hasNode) return;
    const winner = winners.get(rows[idx].loc);
    if (!winner) return;
    winner.shadowed = [...(winner.shadowed ?? []), i.memoryId];
    folded.add(idx);
  });
  return { rows: rows.filter((_, idx) => !folded.has(idx)), hasMore: page.hasMore, endCursor: page.hasMore ? page.endCursor : null };
}
