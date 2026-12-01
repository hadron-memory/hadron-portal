/**
 * portal#2800 — the Edges editor saves only what the person changed. The delta
 * is computed against the edges the editor opened with, so an edge the editor
 * never showed (a deleted or unreadable target) can never end up in it
 * (hrn:node:hadronmemory.com:specs:cor:api:210:02: single-edge mutations are the default; hrn:node:hadronmemory.com:specs:cor:dmo:010:04: a
 * soft delete keeps its edges).
 */
import { describe, expect, it } from 'vitest';
import { applyEdgeOutcome, edgeDelta, reconcileEdges, type EdgeDraft } from './edge-delta';

const e = (edgeId: string | undefined, targetId: string, name = ''): EdgeDraft => ({ edgeId, targetId, name });

describe('edgeDelta', () => {
  it('is empty when nothing changed', () => {
    const base = [e('e1', 't1', 'cites')];
    expect(edgeDelta(base, [...base])).toEqual({ add: [], remove: [] });
  });

  it('adds a draft that has no edge id, and names its target and name', () => {
    expect(edgeDelta([e('e1', 't1')], [e('e1', 't1'), e(undefined, 't2', 'uses')])).toEqual({
      add: [{ targetId: 't2', name: 'uses' }],
      remove: [],
    });
  });

  it('sends an empty name as null, as the old save did', () => {
    expect(edgeDelta([], [e(undefined, 't2', '')]).add).toEqual([{ targetId: 't2', name: null }]);
  });

  it('removes a baseline edge that is gone, by its id', () => {
    expect(edgeDelta([e('e1', 't1'), e('e2', 't2')], [e('e2', 't2')])).toEqual({ add: [], remove: ['e1'] });
  });

  it('a rename is a removal of the old edge plus an add of the new name', () => {
    expect(edgeDelta([e('e1', 't1', 'old')], [e(undefined, 't1', 'new')])).toEqual({
      add: [{ targetId: 't1', name: 'new' }],
      remove: ['e1'],
    });
  });

  it('removing an edge and adding the same one back changes nothing', () => {
    expect(edgeDelta([e('e1', 't1', 'cites')], [e(undefined, 't1', 'cites')])).toEqual({ add: [], remove: [] });
  });

  it('cancels one for one: two baseline duplicates, one re-added, one stays removed', () => {
    expect(edgeDelta([e('e1', 't1'), e('e2', 't1')], [e(undefined, 't1')])).toEqual({ add: [], remove: ['e2'] });
  });
});

// portal#2834: after a save that failed part-way, the editor folds in what the action says it did, so the next
// save is judged against the node as it now is and the person's pending changes stay.
describe('applyEdgeOutcome', () => {
  it('gives the row of a created edge its id, so removing the row removes the edge', () => {
    const { baseline, rows } = applyEdgeOutcome([], [e(undefined, 'a'), e(undefined, 'b')], { removed: [], added: [{ edgeId: 'eA', targetId: 'a', name: null }] });
    expect(rows).toEqual([e('eA', 'a'), e(undefined, 'b')]);
    expect(edgeDelta(baseline, [])).toEqual({ add: [], remove: ['eA'] });
  });

  it('leaves an untouched edge alone when nothing was applied', () => {
    const base = [e('keep', 't1', 'cites')];
    const { baseline, rows } = applyEdgeOutcome(base, [e(undefined, 't1', 'cites'), e(undefined, 'c')], { removed: [], added: [] });
    expect(edgeDelta(baseline, rows.slice(0, 1))).toEqual({ add: [], remove: [] });
  });

  it('an edge the save removed leaves the baseline, so its re-add is an add', () => {
    const { baseline, rows } = applyEdgeOutcome([e('e1', 't1', 'cites')], [e(undefined, 't1', 'cites')], { removed: ['e1'], added: [] });
    expect(baseline).toEqual([]);
    expect(edgeDelta(baseline, rows)).toEqual({ add: [{ targetId: 't1', name: 'cites' }], remove: [] });
  });

  it('a row still showing an edge that is gone becomes an add again, keeping the person\'s choice', () => {
    const { baseline, rows } = applyEdgeOutcome([e('e1', 't1')], [e('e1', 't1')], { removed: ['e1'], added: [] });
    expect(rows).toEqual([e(undefined, 't1')]);
    expect(edgeDelta(baseline, rows)).toEqual({ add: [{ targetId: 't1', name: null }], remove: [] });
  });

  it('a created edge with no row left still joins the baseline, so the delta removes it', () => {
    const { baseline } = applyEdgeOutcome([], [], { removed: [], added: [{ edgeId: 'eA', targetId: 'a', name: 'uses' }] });
    expect(baseline).toEqual([{ edgeId: 'eA', targetId: 'a', name: 'uses' }]);
    expect(edgeDelta(baseline, [])).toEqual({ add: [], remove: ['eA'] });
  });

  it('matches a row to its edge by target and name, and an empty name is no name', () => {
    const { rows } = applyEdgeOutcome([], [e(undefined, 'a', 'x'), e(undefined, 'a', '')], { removed: [], added: [{ edgeId: 'e0', targetId: 'a', name: null }] });
    expect(rows).toEqual([e(undefined, 'a', 'x'), e('e0', 'a', '')]);
  });

  it('keeps what a row carries beyond the three delta fields', () => {
    const row = { ...e(undefined, 'a'), targetName: 'A', targetLoc: 'a' };
    const { baseline, rows } = applyEdgeOutcome<EdgeDraft & { targetName: string; targetLoc: string }>([], [row], { removed: [], added: [{ edgeId: 'eA', targetId: 'a', name: null }] });
    expect(rows[0]).toEqual({ ...row, edgeId: 'eA' });
    expect(baseline[0]).toEqual({ ...row, edgeId: 'eA' });
  });

  it('does not add an edge twice when the baseline already holds it', () => {
    const { baseline } = applyEdgeOutcome([e('eA', 'a')], [e('eA', 'a')], { removed: [], added: [{ edgeId: 'eA', targetId: 'a', name: null }] });
    expect(baseline).toEqual([e('eA', 'a')]);
  });

  it('changes nothing for an empty outcome', () => {
    const base = [e('e1', 't1')];
    const rows = [e('e1', 't1'), e(undefined, 't2')];
    expect(applyEdgeOutcome(base, rows, { removed: [], added: [] })).toEqual({ baseline: base, rows });
  });
});

// portal#2909: after an unconfirmed save the editor reads the node's edges again and lays the person's pending
// changes over them.
describe('reconcileEdges', () => {
  const run = (baseline: EdgeDraft[], rows: EdgeDraft[], held: EdgeDraft[], present = held.map((h) => h.edgeId!)) =>
    reconcileEdges(baseline, rows, held, new Set(present));

  it('gives a pending add the id of the edge the node now holds for it', () => {
    const r = run([], [e(undefined, 'a')], [e('eA', 'a')]);
    expect(r.rows).toEqual([e('eA', 'a')]);
    expect(r.found).toEqual([]);
    expect(edgeDelta(r.baseline, r.rows)).toEqual({ add: [], remove: [] });
  });

  it('lists an edge the node holds that has no row, rather than removing it', () => {
    const r = run([], [], [e('eA', 'a')]);
    expect(r.rows).toEqual([e('eA', 'a')]);
    expect(r.found).toEqual([e('eA', 'a')]);
    expect(edgeDelta(r.baseline, r.rows)).toEqual({ add: [], remove: [] });
  });

  it('keeps a pending removal of an edge the node still holds', () => {
    const r = run([e('e1', 't1')], [], [e('e1', 't1')]);
    expect(r.rows).toEqual([]);
    expect(edgeDelta(r.baseline, r.rows)).toEqual({ add: [], remove: ['e1'] });
  });

  it('forgets a pending removal that has already happened', () => {
    const r = run([e('e1', 't1')], [], []);
    expect(edgeDelta(r.baseline, r.rows)).toEqual({ add: [], remove: [] });
    expect(r.dropped).toEqual([]);
  });

  it('drops an untouched row whose edge is gone, and reports it', () => {
    const r = run([e('e1', 't1')], [e('e1', 't1')], []);
    expect(r.rows).toEqual([]);
    expect(r.dropped).toEqual([e('e1', 't1')]);
  });

  it('creates again an edge removed and re-added that is gone', () => {
    const r = run([e('e1', 't1')], [e(undefined, 't1')], []);
    expect(edgeDelta(r.baseline, r.rows)).toEqual({ add: [{ targetId: 't1', name: null }], remove: [] });
  });

  it('cancels an edge removed and re-added that still exists', () => {
    const r = run([e('e1', 't1', 'cites')], [e(undefined, 't1', 'cites')], [e('e1', 't1', 'cites')]);
    expect(edgeDelta(r.baseline, r.rows)).toEqual({ add: [], remove: [] });
    expect(r.found).toEqual([]);
  });

  it('matches by target and name', () => {
    const r = run([], [e(undefined, 'a', 'x')], [e('eY', 'a', 'y')]);
    expect(r.rows).toEqual([e(undefined, 'a', 'x'), e('eY', 'a', 'y')]);
    expect(r.found).toEqual([e('eY', 'a', 'y')]);
  });

  it('does not list an edge twice when a row already carries its id', () => {
    const r = run([], [e('eA', 'a')], [e('eA', 'a')]);
    expect(r.rows).toEqual([e('eA', 'a')]);
    expect(r.found).toEqual([]);
  });

  it('refreshes what a kept row carries from the node', () => {
    const r = run([e('e1', 't1', 'old')], [e('e1', 't1', 'old')], [e('e1', 't1', 'new')]);
    expect(r.rows).toEqual([e('e1', 't1', 'new')]);
  });

  // The edge exists but its target can no longer be listed: it is not "gone", and a removal of it still stands.
  it('keeps the row, and a pending removal, of an edge that is present but cannot be listed', () => {
    const r = run([e('kept', 't1'), e('removed', 't2')], [e('kept', 't1')], [], ['kept', 'removed']);
    expect(r.rows).toEqual([e('kept', 't1')]);
    expect(r.dropped).toEqual([]);
    expect(edgeDelta(r.baseline, r.rows)).toEqual({ add: [], remove: ['removed'] });
  });
});
