/**
 * portal#2800 — what the node Edges editor submits: only the edges the person
 * changed, not the whole outgoing set. `updateNode(edges:)` replaces the whole
 * set (hrn:node:hadronmemory.com:specs:cor:api:210:02) and would drop an edge the editor never showed, such as
 * one to a soft-deleted node, which a restore expects to find again
 * (hrn:node:hadronmemory.com:specs:cor:dmo:010:04). The delta is computed against the edges the editor opened
 * with, so an edge it never listed cannot appear in it.
 */

/** One edge in the editor. `edgeId` is set for an edge that existed when the editor opened. */
export interface EdgeDraft {
  edgeId?: string;
  targetId: string;
  name: string;
}

export interface EdgeDelta {
  add: Array<{ targetId: string; name: string | null }>;
  remove: string[];
}

const keyOf = (e: { targetId: string; name: string }) => JSON.stringify([e.targetId, e.name]);

export function edgeDelta(
  baseline: EdgeDraft[],
  current: EdgeDraft[],
  options: { cancelReadd?: boolean } = {},
): EdgeDelta {
  const kept = new Set(current.map((e) => e.edgeId).filter((id): id is string => !!id));
  const removed = baseline.filter((e) => e.edgeId && !kept.has(e.edgeId));
  const added = current.filter((e) => !e.edgeId);
  // Removing an edge and adding the same target and name back is no change, so
  // it neither deletes the edge nor loses what the edge carries (its condition
  // and priority). One for one, so duplicates cancel singly. A caller turns this
  // off once a save has failed part-way: the baseline is then stale, an edge it
  // removed may already be gone, and cancelling would send nothing.
  const cancelled = new Set<string>();
  const stillAdded: EdgeDraft[] = [];
  for (const a of added) {
    const match = options.cancelReadd === false ? undefined : removed.find((r) => !cancelled.has(r.edgeId!) && keyOf(r) === keyOf(a));
    if (match) cancelled.add(match.edgeId!);
    else stillAdded.push(a);
  }
  return {
    add: stillAdded.map((e) => ({ targetId: e.targetId, name: e.name || null })),
    remove: removed.filter((e) => !cancelled.has(e.edgeId!)).map((e) => e.edgeId!),
  };
}
