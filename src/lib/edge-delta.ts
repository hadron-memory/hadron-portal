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

export function edgeDelta(baseline: EdgeDraft[], current: EdgeDraft[]): EdgeDelta {
  const kept = new Set(current.map((e) => e.edgeId).filter((id): id is string => !!id));
  const removed = baseline.filter((e) => e.edgeId && !kept.has(e.edgeId));
  const added = current.filter((e) => !e.edgeId);
  // Removing an edge and adding the same target and name back is no change, so
  // it neither deletes the edge nor loses what the edge carries (its condition
  // and priority). One for one, so duplicates cancel singly. This holds after a
  // failed save too, because `applyEdgeOutcome` keeps the baseline true to the
  // node: an edge the save really removed is no longer in it, so its re-add is
  // an add and is not cancelled (portal#2834).
  const cancelled = new Set<string>();
  const stillAdded: EdgeDraft[] = [];
  for (const a of added) {
    const match = removed.find((r) => !cancelled.has(r.edgeId!) && keyOf(r) === keyOf(a));
    if (match) cancelled.add(match.edgeId!);
    else stillAdded.push(a);
  }
  return {
    add: stillAdded.map((e) => ({ targetId: e.targetId, name: e.name || null })),
    remove: removed.filter((e) => !cancelled.has(e.edgeId!)).map((e) => e.edgeId!),
  };
}

/**
 * What a failed save left on the node, as the action reports it: the ids that
 * are gone, and the adds the node now holds with the edge each one became.
 */
export interface EdgeOutcome {
  removed: string[];
  added: Array<{ edgeId: string; targetId: string; name: string | null }>;
}

/**
 * portal#2834: fold what a failed save did into the editor, so the next save is
 * judged against the node as it now is and the person's pending changes stay.
 *
 * - A removed id leaves the baseline. A row still showing it (the edge went
 *   while the person kept it) becomes an add again, so their choice to keep it
 *   survives.
 * - An added edge joins the baseline, and the row the person made for it takes
 *   its edge id. Removing that row then removes the edge, and keeping it leaves
 *   it alone. With no row left for it, the edge stays in the baseline all the
 *   same, so the delta removes it.
 *
 * Rows and baseline keep whatever else they carry (display names); an edge only
 * the report knew gets the three fields a delta reads.
 */
export function applyEdgeOutcome<T extends EdgeDraft>(
  baseline: T[],
  rows: T[],
  outcome: EdgeOutcome,
): { baseline: T[]; rows: T[] } {
  const gone = new Set(outcome.removed);
  const nextBaseline = baseline.filter((e) => !(e.edgeId && gone.has(e.edgeId)));
  const nextRows = rows.map((r) => (r.edgeId && gone.has(r.edgeId) ? { ...r, edgeId: undefined } : r));
  for (const a of outcome.added) {
    if (nextBaseline.some((e) => e.edgeId === a.edgeId)) continue;
    const name = a.name ?? '';
    const i = nextRows.findIndex((r) => !r.edgeId && r.targetId === a.targetId && r.name === name);
    if (i >= 0) nextRows[i] = { ...nextRows[i], edgeId: a.edgeId };
    nextBaseline.push({ ...(i >= 0 ? nextRows[i] : { targetId: a.targetId, name }), edgeId: a.edgeId } as T);
  }
  return { baseline: nextBaseline, rows: nextRows };
}
