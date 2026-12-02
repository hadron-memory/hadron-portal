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
export type TreeRow = ChildRow & { hasNode: boolean };

/**
 * portal#2924: a segment folded into the row of the node that shadows it (the nearest memory's node wins,
 * hrn:node:hadronmemory.com:specs:cor:dmo:050:14): the shadowed `memoryId`'s segment at `loc`, `into` the row of the memory whose node won.
 * The folder of that row also lists the shadowed memory's children. A page names it even when the winner's row was
 * on an earlier page. Data for the folder, never shown.
 */
export type TreeShadow = { loc: string; memoryId: string; into: string };

/** The server's cap on `NodeFilter.locs` entries and on a findNodes page. */
const LOCS_PAGE = 200;

export async function readSegmentsPage(
  client: ReturnType<typeof gqlClient>,
  memoryId: string,
  parentLoc: string,
  after: string | null,
): Promise<{ rows: TreeRow[]; hasMore: boolean; endCursor: string | null; shadows: TreeShadow[] }> {
  const d = await client.request<{
    memoryLocSegments: { hasMore: boolean; endCursor: string | null; items: Array<{ segment: string; hasNode: boolean; memoryId: string }> };
  }>(LOC_SEGMENTS_QUERY, { memoryId, parentLoc, limit: CHILDREN_PAGE_SIZE, after });
  const page = d.memoryLocSegments;
  const locOf = (segment: string) => (parentLoc === '' ? segment : `${parentLoc}:${segment}`);
  const key = (memory: string, loc: string) => `${memory}\u0000${loc}`;
  const pairs = page.items.filter((i) => i.hasNode).map((i) => ({ key: key(i.memoryId, locOf(i.segment)), loc: locOf(i.segment) }));
  const wanted = new Set(pairs.map((p) => p.key));
  const locs = [...new Set(page.items.filter((i) => i.hasNode).map((i) => locOf(i.segment)))];
  const nodes = new Map<string, ChildRow>();
  // The node the locs read returned for each loc: the one that wins there. Only a memory the viewer is reading
  // counts (the viewed one, or one whose segments this page lists), so a node of a stranger never folds a segment.
  const inScope = new Set([memoryId, ...page.items.map((i) => i.memoryId)]);
  const winnerAt = new Map<string, ChildRow>();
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
        const row = { ...n, openThreads: commentSummary?.openThreads ?? 0 };
        if (inScope.has(n.memoryId) && !winnerAt.has(n.loc)) winnerAt.set(n.loc, row);
        if (wanted.has(k)) nodes.set(k, row);
      }
      if (c.findNodes.hits.length < LOCS_PAGE || pairs.every((p) => nodes.has(p.key))) break;
    }
    // A shadowed segment is not a mismatch: the locs read never returns an overridden base node. Only a pair with
    // no node at its loc, from any memory, is one.
    const missing = pairs.filter((p) => !nodes.has(p.key) && !winnerAt.has(p.loc)).length;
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
  // overridden base node, so it would render as a node-less branch beside the real row. Drop it and name it, with
  // the memory whose node won, so the winner's folder keeps its children. The winner may be on another page (the
  // segment read pages 20 at a time, own segments first), so the fold goes by the locs read, not by this page's
  // rows. A segment with no node (`hasNode` false) is not a shadow: a branch beside a node at one loc is the
  // shared segment of #2921.
  const shadows: TreeShadow[] = [];
  const kept = rows.filter((r, idx) => {
    const i = page.items[idx];
    if (!i.hasNode || r.hasNode) return true;
    const winner = winnerAt.get(r.loc);
    if (!winner) return true;
    shadows.push({ loc: r.loc, memoryId: i.memoryId, into: winner.memoryId });
    return false;
  });
  return { rows: kept, hasMore: page.hasMore, endCursor: page.hasMore ? page.endCursor : null, shadows };
}
