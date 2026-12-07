import type { gqlClient } from '$lib/server/api';
import { LOC_SEGMENTS_QUERY, NODE_BELOW_QUERY, NODE_CHILDREN_QUERY, NODE_LOCS_QUERY } from '$lib/server/queries';
import type { MemoryNode } from '$lib/types';
import type { TreeShadow } from '$lib/nodes-tab-client';
import { classViewNodeTypes, type NodeClassView } from '$lib/node-class-view';
import { INSTRUCTION_NODE_TYPE } from '$lib/definition-nodes';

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
type ChildHit = Omit<ChildRow, 'openThreads'> & { commentSummary: { openThreads: number } | null; memory?: { name: string | null } | null };

export async function readChildrenPage(
  client: ReturnType<typeof gqlClient>,
  memoryId: string,
  parentLoc: string,
  offset: number,
  view: NodeClassView = 'knowledge',
): Promise<{ children: ChildRow[]; hasMore: boolean }> {
  // portal#2695: Instructions names the instruction class; Knowledge names no type, as before.
  const d = await client.request<{ findNodes: { hits: Array<{ node: ChildHit }> } }>(NODE_CHILDREN_QUERY, {
    memoryId,
    childrenOf: parentLoc,
    // Sent only when named, so a Knowledge read is the request it always was.
    ...(view === 'instructions' ? { nodeTypes: classViewNodeTypes(view) } : {}),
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
 * portal#2695: a view names the instruction class on the locs read (Instructions) or none (Knowledge); see
 * $lib/node-class-view. Knowledge reads the locs of a node-backed segment it could not join once more by name, to
 * hide the instruction nodes the unqualified read leaves out instead of showing them as branches.
 */
export type TreeRow = ChildRow & { hasNode: boolean; sourceMemoryName?: string | null };

/** The server's cap on `NodeFilter.locs` entries and on a findNodes page. */
const LOCS_PAGE = 200;

export async function readSegmentsPage(
  client: ReturnType<typeof gqlClient>,
  memoryId: string,
  parentLoc: string,
  after: string | null,
  view: NodeClassView = 'knowledge',
): Promise<{ rows: TreeRow[]; hasMore: boolean; endCursor: string | null; shadows: TreeShadow[] }> {
  const d = await client.request<{
    memoryLocSegments: { hasMore: boolean; endCursor: string | null; items: Array<{ segment: string; hasNode: boolean; memoryId: string }> };
  }>(LOC_SEGMENTS_QUERY, { memoryId, parentLoc, limit: CHILDREN_PAGE_SIZE, after });
  const page = d.memoryLocSegments;
  const locOf = (segment: string) => (parentLoc === '' ? segment : `${parentLoc}:${segment}`);
  const key = (memory: string, loc: string) => `${memory}\u0000${loc}`;
  const nodeBacked = page.items.filter((i) => i.hasNode);
  const pairs = nodeBacked.map((i) => ({ key: key(i.memoryId, locOf(i.segment)), loc: locOf(i.segment) }));
  const wanted = new Set(pairs.map((p) => p.key));
  // portal#2924: the real segment read drops an overridden inherited node from `has_node`, so a shadowed inherited
  // segment arrives as a node-less branch (it exists only while that memory has nodes below the loc). To tell it
  // from a plain branch the locs read also names the locs of the page's INHERITED branches, and only those: an own
  // branch is never shadowed, so a page of own branches still reads no nodes.
  const branchLocs = page.items.filter((i) => !i.hasNode && i.memoryId !== memoryId).map((i) => locOf(i.segment));
  const locs = [...new Set([...nodeBacked.map((i) => locOf(i.segment)), ...branchLocs])];
  const nodes = new Map<string, ChildRow & { sourceMemoryName?: string | null }>();
  // The node the locs read returned for each loc: the one that wins there. The read is for the viewed memory, so every
  // node it returns is in that memory's readable chain; a winner need not have a segment on this page (its memory's
  // segments can be on an earlier one).
  const winnerAt = new Map<string, ChildRow>();
  // portal#2695: the pairs whose node is an instruction while the view is Knowledge: the segment read lists every
  // type, the unqualified locs read leaves system nodes out, so such a segment is read once more by name and hidden.
  const instructionPairs = new Set<string>();
  const readLocs = async (names: string[], nodeTypes: string[] | null, onNode: (row: ChildRow & { sourceMemoryName?: string | null }) => void, done: () => boolean = () => false) => {
    for (let offset = 0; ; offset += LOCS_PAGE) {
      const c = await client.request<{ findNodes: { hits: Array<{ node: ChildHit }> } }>(NODE_LOCS_QUERY, {
        memoryId,
        locs: names,
        // Sent only when named, so a Knowledge read is the request it always was.
        ...(nodeTypes ? { nodeTypes } : {}),
        limit: LOCS_PAGE,
        offset,
      });
      for (const { node: { commentSummary, memory, ...n } } of c.findNodes.hits) onNode({ ...n, openThreads: commentSummary?.openThreads ?? 0, sourceMemoryName: memory?.name ?? null });
      if (c.findNodes.hits.length < LOCS_PAGE || done()) break;
    }
  };
  if (locs.length > 0) {
    await readLocs(locs, classViewNodeTypes(view), (row) => {
      if (!winnerAt.has(row.loc)) winnerAt.set(row.loc, row);
      const k = key(row.memoryId, row.loc);
      if (wanted.has(k)) nodes.set(k, row);
    }, () => pairs.every((p) => nodes.has(p.key)));
    if (view === 'knowledge') {
      const unread = pairs.filter((p) => !nodes.has(p.key) && !winnerAt.has(p.loc));
      if (unread.length > 0) {
        await readLocs([...new Set(unread.map((p) => p.loc))], [INSTRUCTION_NODE_TYPE], (row) => {
          const k = key(row.memoryId, row.loc);
          if (wanted.has(k)) instructionPairs.add(k);
        });
      }
      // A shadowed segment is not a mismatch: the locs read never returns an overridden base node. Only a pair with
      // no node at its loc, from any memory, and no instruction there either, is one.
      const missing = pairs.filter((p) => !nodes.has(p.key) && !winnerAt.has(p.loc) && !instructionPairs.has(p.key)).length;
      if (missing > 0) {
        // portal#2920: the memory id and the counts name the read; no loc from the page goes into the log.
        console.warn(`[node-children] memoryLocSegments/locs mismatch in memory ${memoryId} under "${parentLoc}": ${missing} of ${wanted.size} node-backed segments had no node in the locs read`);
      }
    }
  }
  // The rows of the other view are not this view's: a node-backed segment with no node of this view's class is hidden.
  const hidden = (i: { hasNode: boolean; memoryId: string; segment: string }) => {
    if (!i.hasNode) return false;
    const k = key(i.memoryId, locOf(i.segment));
    return view === 'instructions' ? !nodes.has(k) && !winnerAt.has(locOf(i.segment)) : instructionPairs.has(k);
  };
  // portal#2695 (blind P2): a segment whose own node is the other class can still have this view's nodes below it
  // (a Knowledge `guides` over an Instruction `guides:setup`). Hiding it would strand them, so it is asked once, by
  // prefix, whether this view has anything below: if so it stays as a folder with no node of its own.
  const hiddenItems = page.items.filter(hidden);
  const folderKeys = new Set<string>();
  // portal#2956: the segment read says only `hasNode` for a branch with no node of its own, not what class lies below
  // it, so such a branch is asked the same question and dropped when nothing of this view is below. A failed probe
  // shows the branch: the probe sorts a branch into a view, it never decides access.
  // Known limit: Knowledge names no type, and the unqualified read also leaves out chat-message nodes
  // (UNQUALIFIED_SEARCH_EXCLUDED_NODE_TYPES, #2836), so a branch holding only chat messages is hidden there as well.
  const bareItems = page.items.filter((i) => !i.hasNode);
  const emptyBareKeys = new Set<string>();
  let failedProbes = 0;
  const below = (loc: string) =>
    client.request<{ findNodes: { hits: Array<{ node: { id: string } }> } }>(NODE_BELOW_QUERY, {
      memoryId,
      locPrefix: `${loc}:`,
      ...(classViewNodeTypes(view) ? { nodeTypes: classViewNodeTypes(view) } : {}),
    });
  await Promise.all([
    ...hiddenItems.map(async (i) => {
      const loc = locOf(i.segment);
      if ((await below(loc)).findNodes.hits.length > 0) folderKeys.add(key(i.memoryId, loc));
    }),
    ...bareItems.map(async (i) => {
      const loc = locOf(i.segment);
      try {
        if ((await below(loc)).findNodes.hits.length === 0) emptyBareKeys.add(key(i.memoryId, loc));
      } catch {
        // shown
        failedProbes += 1;
      }
    }),
  ]);
  if (failedProbes > 0) {
    // portal#2960: one line per page, so a degraded tree is visible. portal#2920: no loc from the page, and not the
    // error either, whose message may repeat the probed prefix.
    console.warn(`[node-children] node-less branch probe failed in memory ${memoryId}: ${failedProbes} of ${bareItems.length} probes failed, those branches are shown`);
  }
  const shown = page.items.filter((i) => (i.hasNode ? !hidden(i) || folderKeys.has(key(i.memoryId, locOf(i.segment))) : !emptyBareKeys.has(key(i.memoryId, locOf(i.segment)))));
  const rows: TreeRow[] = shown.map((i) => {
    const loc = locOf(i.segment);
    const node = i.hasNode && !folderKeys.has(key(i.memoryId, loc)) ? nodes.get(key(i.memoryId, loc)) : undefined;
    if (node) return { ...node, hasNode: true };
    // A branch with no node of its own: the id is a stable key for the row, never a node id.
    return {
      id: `segment:${i.memoryId}:${loc}`, loc, name: i.segment, description: null, nodeType: '', tags: [], seq: null,
      isRunnable: null, openThreads: 0, memoryId: i.memoryId, hasNode: false,
    } as TreeRow;
  });
  // portal#2924: an inherited node the viewed memory (or a nearer one) overrides is ONE row at its loc, joined to
  // the node that wins. The segment read drops an overridden node from `has_node`, but the inherited memory's segment
  // there still exists while it has nodes below the loc, so it arrives as a node-less branch beside the winner's row.
  // Drop it and name it, with the memory whose node won, so the winner's folder keeps its children. The winner may be
  // on another page (the segment read pages 20 at a time, own segments first), so the fold goes by the locs read,
  // not by this page's rows. A shared segment no memory holds a node at is not a shadow: it is two rows (#2921).
  const shadows: TreeShadow[] = [];
  const kept = rows.filter((r, idx) => {
    const i = shown[idx];
    // Only a row with no node of its own can be folded: an inherited branch, or a node-backed segment the locs read
    // answered with another memory's node. An own branch stays (the winner could only be a farther memory's).
    if (r.hasNode || (!i.hasNode && i.memoryId === memoryId)) return true;
    const winner = winnerAt.get(r.loc);
    if (!winner || winner.memoryId === i.memoryId) return true;
    shadows.push({ loc: r.loc, memoryId: i.memoryId, into: winner.memoryId });
    return false;
  });
  return { rows: kept, hasMore: page.hasMore, endCursor: page.hasMore ? page.endCursor : null, shadows };
}
