/**
 * portal#2800 — the Edges editor saves only what the person changed. The delta
 * is computed against the edges the editor opened with, so an edge the editor
 * never showed (a deleted or unreadable target) can never end up in it
 * (hrn:node:hadronmemory.com:specs:cor:api:210:02: single-edge mutations are the default; hrn:node:hadronmemory.com:specs:cor:dmo:010:04: a
 * soft delete keeps its edges).
 */
import { describe, expect, it } from 'vitest';
import { edgeDelta, type EdgeDraft } from './edge-delta';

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

  // After a save that failed part-way, the editor's baseline no longer matches the node: an edge it
  // removed may already be gone. Cancelling a re-add against that baseline would send nothing.
  it('with cancelling off, a removal and a re-add of the same edge are both sent', () => {
    expect(edgeDelta([e('e1', 't1', 'cites')], [e(undefined, 't1', 'cites')], { cancelReadd: false })).toEqual({
      add: [{ targetId: 't1', name: 'cites' }],
      remove: ['e1'],
    });
  });
});
