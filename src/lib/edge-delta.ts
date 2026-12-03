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
  // and priority). One for one, so duplicates cancel singly. This holds only
  // against a baseline that is true to the node. After a failed save
  // `applyEdgeOutcome` keeps it so (portal#2834); where the outcome could not be
  // confirmed the editor offers no save until `reconcileEdges` has laid the rows
  // over a fresh read (portal#2909).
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
 * What the node held after a failed save, as the action reads it back, judged
 * against what the save asked for: the requested removals the node no longer
 * has, and the requested adds it now holds, each with its edge's id. When the
 * read-back itself failed it is what the save's own calls answered, `incomplete`.
 */
export interface EdgeOutcome {
  removed: string[];
  added: Array<{ edgeId: string; targetId: string; name: string | null }>;
  /**
   * The read-back failed, so this is only what the save's own calls answered. It is true as far as it goes, and
   * the caller must not treat the rest as settled: a change may have taken effect without an answer.
   */
  incomplete?: true;
}

/**
 * portal#2834: fold what a failed save did into the editor, so the next save is
 * judged against the node as it now is and the person's pending changes stay.
 *
 * - A removed id leaves the baseline. A row still showing it (the person
 *   changed rows while the save was in flight) becomes an add again, so their
 *   choice to keep it survives.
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
    // The cast is deliberate: an edge with no row has only the three fields a delta reads, not whatever else T carries.
    nextBaseline.push({ ...(i >= 0 ? nextRows[i] : { targetId: a.targetId, name }), edgeId: a.edgeId } as T);
  }
  return { baseline: nextBaseline, rows: nextRows };
}

/**
 * portal#2909: lay the editor's pending changes over a fresh read of the node, after a save whose outcome could not
 * be confirmed. `held` is the edges the editor can list; `present` is the id of every outgoing edge the node has,
 * listable or not.
 *
 * - A row whose edge is still there is refreshed from the node. One whose edge can no longer be listed stays as it
 *   was, and one whose edge is gone leaves the list (`dropped`).
 * - A pending removal stands while its edge is there, and is forgotten once it is gone.
 * - An edge the editor did not know is one the save created without answering, or another writer's. A pending add of
 *   the same target and name takes its id. Otherwise it gets a row (`found`), so it is never removed unseen.
 * - Every other pending add stays pending.
 *
 * The new baseline is what the node holds, so `edgeDelta` against it is true again.
 */
export function reconcileEdges<T extends EdgeDraft>(
  baseline: T[],
  rows: T[],
  held: T[],
  present: ReadonlySet<string>,
): { baseline: T[]; rows: T[]; dropped: T[]; found: T[] } {
  const heldById = new Map(held.map((e) => [e.edgeId, e]));
  const known = new Set(baseline.map((e) => e.edgeId));
  const dropped: T[] = [];
  const nextRows: T[] = [];
  for (const r of rows) {
    if (!r.edgeId) nextRows.push(r);
    else if (present.has(r.edgeId)) nextRows.push(heldById.get(r.edgeId) ?? r);
    else dropped.push(r);
  }
  const found: T[] = [];
  for (const h of held) {
    if (known.has(h.edgeId) || nextRows.some((r) => r.edgeId === h.edgeId)) continue;
    const i = nextRows.findIndex((r) => !r.edgeId && keyOf(r) === keyOf(h));
    if (i >= 0) nextRows[i] = h;
    else {
      nextRows.push(h);
      found.push(h);
    }
  }
  const unlisted = baseline.filter((e) => e.edgeId && present.has(e.edgeId) && !heldById.has(e.edgeId));
  return { baseline: [...held, ...unlisted], rows: nextRows, dropped, found };
}
