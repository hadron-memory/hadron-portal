import type { gqlClient } from '$lib/server/api';
import { LOC_SEGMENTS_QUERY, NODE_CHILDREN_QUERY } from '$lib/server/queries';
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
 * The node data for the `hasNode` segments comes from the `childrenOf` read, joined BY LOC and memory. Within
 * one memory the two reads order node-backed rows the same way (hrn:node:hadronmemory.com:specs:cor:api:090:05 "Order"), so the segments
 * page's node-backed rows are the next `nodeOffset` rows of `childrenOf`. Under inheritance that parity is
 * not exact (`memoryLocSegments` groups by memory, `childrenOf` interleaves by position and loc), so the
 * window can miss an inherited node: the join by loc and memory degrades it to a branch and logs the drift. A `hasNode` row with no node in that read (the reads can differ) is
 * shown as a branch without a node rather than dropped. No node-type filter is added on either read.
 */
export type TreeRow = ChildRow & { hasNode: boolean };

export async function readSegmentsPage(
  client: ReturnType<typeof gqlClient>,
  memoryId: string,
  parentLoc: string,
  after: string | null,
  nodeOffset: number,
): Promise<{ rows: TreeRow[]; hasMore: boolean; endCursor: string | null; nodeConsumed: number }> {
  const d = await client.request<{
    memoryLocSegments: { hasMore: boolean; endCursor: string | null; items: Array<{ segment: string; hasNode: boolean; memoryId: string }> };
  }>(LOC_SEGMENTS_QUERY, { memoryId, parentLoc, limit: CHILDREN_PAGE_SIZE, after });
  const page = d.memoryLocSegments;
  const backed = page.items.filter((i) => i.hasNode).length;
  const nodes = new Map<string, ChildRow>();
  let nodeConsumed = 0;
  if (backed > 0) {
    const c = await client.request<{ findNodes: { hits: Array<{ node: ChildHit }> } }>(NODE_CHILDREN_QUERY, {
      memoryId,
      childrenOf: parentLoc,
      limit: backed,
      offset: nodeOffset,
    });
    nodeConsumed = c.findNodes.hits.length;
    for (const { node: { commentSummary, ...n } } of c.findNodes.hits) {
      nodes.set(`${n.memoryId}\u0000${n.loc}`, { ...n, openThreads: commentSummary?.openThreads ?? 0 });
    }
  }
  // The two reads agree on sibling order (hrn:node:hadronmemory.com:specs:cor:api:090:05 "Order"), so every node-backed segment should meet its
  // node. When one does not, the reads have drifted (a write between them, or an ordering change): say so
  // loudly in the server log instead of letting a branch quietly lose its link.
  if (backed > 0) {
    const wanted = new Set(page.items.filter((i) => i.hasNode).map((i) => `${i.memoryId}\u0000${parentLoc === '' ? i.segment : `${parentLoc}:${i.segment}`}`));
    const missing = [...wanted].filter((k) => !nodes.has(k)).length;
    if (missing > 0) {
      console.warn(`[node-children] memoryLocSegments/childrenOf drift under "${parentLoc}": ${missing} of ${backed} node-backed segments had no node in the window at offset ${nodeOffset}`);
    }
  }
  const rows: TreeRow[] = page.items.map((i) => {
    const loc = parentLoc === '' ? i.segment : `${parentLoc}:${i.segment}`;
    const node = i.hasNode ? nodes.get(`${i.memoryId}\u0000${loc}`) : undefined;
    if (node) return { ...node, hasNode: true };
    // A branch with no node of its own: the id is a stable key for the row, never a node id.
    return {
      id: `segment:${i.memoryId}:${loc}`, loc, name: i.segment, description: null, nodeType: '', tags: [], seq: null,
      isRunnable: null, openThreads: 0, memoryId: i.memoryId, hasNode: false,
    } as TreeRow;
  });
  return { rows, hasMore: page.hasMore, endCursor: page.hasMore ? page.endCursor : null, nodeConsumed };
}
