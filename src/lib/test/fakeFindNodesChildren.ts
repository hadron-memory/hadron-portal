/**
 * A stand-in for the server's `findNodes` answer to the `childrenOf` read the
 * node page and the new-node page make, modelled on the producer
 * (hrn:node:hadronmemory.com:hadron-portal:findings:untyped-json-fixtures-must-follow-producer).
 *
 * `childrenOf` (hadron-server#2832, hrn:node:hadronmemory.com:specs:cor:api:090:02): the nodes whose loc is
 * exactly `childrenOf` plus one segment; `""` is the top level. With no query
 * and no sort the order is the sibling order of hrn:node:hadronmemory.com:specs:cor:dmo:020:01, "Order A"
 * (Holger, Piona 6548016260): positioned nodes first by `seq`, then the rest
 * by loc. `total` is null on this filter, and nothing says whether more rows
 * exist. Any other read throws: this fake models no other filter.
 *
 * `limit` clamps to the server's 1-200 and `offset` skips, as `findNodes` does.
 * Locs compare with plain `<`, so keep fixture locs ASCII.
 */
export type FakeChildRow = {
  id: string; loc: string; name?: string | null; seq?: number | null; memoryId?: string;
  nodeType?: string; tags?: string[]; isRunnable?: boolean | null; description?: string | null;
  commentSummary?: { openThreads: number } | null;
};

export const siblingOrder = (a: FakeChildRow, b: FakeChildRow): number => {
  const as = a.seq ?? null;
  const bs = b.seq ?? null;
  if (as !== null && bs !== null && as !== bs) return as - bs;
  if (as !== null && bs === null) return -1;
  if (as === null && bs !== null) return 1;
  return a.loc < b.loc ? -1 : a.loc > b.loc ? 1 : 0;
};

export function fakeFindNodesChildren(rows: FakeChildRow[], memoryId: string) {
  return (vars: Record<string, unknown> = {}) => {
    const limit = Math.min(200, Math.max(1, Number(vars.limit ?? 20)));
    const offset = Math.max(0, Number(vars.offset ?? 0));
    const inMemory = rows.filter((n) => (n.memoryId ?? memoryId) === ((vars.memoryId as string | undefined) ?? memoryId));
    const hit = (n: FakeChildRow) => ({
      node: {
        id: n.id, loc: n.loc, name: n.name === undefined ? n.loc : n.name, description: n.description ?? null,
        nodeType: n.nodeType ?? 'info', tags: n.tags ?? [], seq: n.seq ?? null, isRunnable: n.isRunnable ?? null,
        memoryId: n.memoryId ?? memoryId, commentSummary: n.commentSummary ?? null,
      },
    });
    if (typeof vars.childrenOf !== 'string') throw new Error('fakeFindNodesChildren answers only a childrenOf read');
    const parent = vars.childrenOf;
    const direct = inMemory
      .filter((n) => (parent === '' ? !n.loc.includes(':') : n.loc.startsWith(`${parent}:`) && !n.loc.slice(parent.length + 1).includes(':')))
      .sort(siblingOrder);
    return { findNodes: { total: null, hits: direct.slice(offset, offset + limit).map(hit) } };
  };
}

/**
 * portal#2907: the server's `findNodes` answer to a `locs` read (hadron-server#5568,
 * hrn:node:hadronmemory.com:specs:cor:api:090:02): the nodes whose loc equals one of `locs`, in the memory
 * scope (`memoryId`), in the browse order, `limit` clamped 1-200 and `offset` skipping. No total, no
 * order of its own. An empty list, more than 200 entries or a `nodeTypes` argument is not modelled: the
 * server refuses the first two and the portal never sends the third, so the fake throws on all three.
 *
 * portal#2920: the memory scope is explicit. `scope` lists the memories the read covers (the viewed memory
 * and what it inherits); it defaults to the viewed memory alone. A request that names another memory reads
 * that memory alone.
 */
export function fakeFindNodesLocs(rows: FakeChildRow[], memoryId: string, scope: string[] = [memoryId]) {
  return (vars: Record<string, unknown> = {}) => {
    const locs = vars.locs;
    if (!Array.isArray(locs) || locs.length === 0 || locs.length > 200) throw new Error('fakeFindNodesLocs: locs must hold 1-200 entries');
    if ('nodeTypes' in vars) throw new Error('fakeFindNodesLocs: the tree sends no nodeTypes');
    const limit = Math.min(200, Math.max(1, Number(vars.limit ?? 20)));
    const offset = Math.max(0, Number(vars.offset ?? 0));
    const wanted = new Set(locs as string[]);
    const requested = vars.memoryId as string | undefined;
    const readScope = requested === undefined || requested === memoryId ? scope : [requested];
    const inScope = rows
      .filter((n) => readScope.includes(n.memoryId ?? memoryId) && wanted.has(n.loc))
      .sort(siblingOrder);
    const hit = (n: FakeChildRow) => ({
      node: {
        id: n.id, loc: n.loc, name: n.name === undefined ? n.loc : n.name, description: n.description ?? null,
        nodeType: n.nodeType ?? 'info', tags: n.tags ?? [], seq: n.seq ?? null, isRunnable: n.isRunnable ?? null,
        memoryId: n.memoryId ?? memoryId, commentSummary: n.commentSummary ?? null,
      },
    });
    return { findNodes: { hits: inScope.slice(offset, offset + limit).map(hit) } };
  };
}
