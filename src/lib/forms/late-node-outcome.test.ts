/**
 * portal#2966 (QA F1 on #2982): the notice named the node the reader had moved TO, because the page instance being
 * destroyed already held the next node's data and its origin was read at destroy time. A request keeps the node it
 * was sent from.
 */
import { describe, expect, it, vi } from 'vitest';
import { trackNodeRequests, type LateNodeOutcome } from './late-node-outcome';

describe('trackNodeRequests', () => {
  it('reports the node a request was sent from, not the one the page holds when it is destroyed', () => {
    let current: LateNodeOutcome = { name: 'Foo', urn: 'hrn:node:acme.com:mem-a:foo' };
    const report = vi.fn();
    const tracker = trackNodeRequests(() => current, report);
    const controller = new AbortController();
    tracker.submit('delete')({ controller });
    current = { name: 'Bar', urn: 'hrn:node:acme.com:mem-a:bar' };
    expect(tracker.abandonAll()).toBe(true);
    expect(controller.signal.aborted).toBe(true);
    expect(report).toHaveBeenCalledExactlyOnceWith({ name: 'Foo', urn: 'hrn:node:acme.com:mem-a:foo' });
  });

  it('a page\'s own fetch is tracked the same way, and an answered request is not reported', () => {
    let current: LateNodeOutcome = { name: 'Foo', urn: 'u:foo' };
    const report = vi.fn();
    const tracker = trackNodeRequests(() => current, report);
    const signal = tracker.begin();
    current = { name: 'Bar', urn: 'u:bar' };
    const done = tracker.begin();
    tracker.end(done);
    expect(done.aborted).toBe(false);
    tracker.abandonAll();
    expect(signal.aborted).toBe(true);
    expect(report).toHaveBeenCalledExactlyOnceWith({ name: 'Foo', urn: 'u:foo' });
    expect(tracker.destroyed).toBe(true);
  });

  it('two overlapping requests of one kind are tracked apart: the first ending does not end the second', () => {
    const report = vi.fn();
    const tracker = trackNodeRequests(() => ({ name: 'Foo', urn: 'u:foo' }), report);
    const first = tracker.begin();
    const second = tracker.begin();
    tracker.end(first);
    tracker.abandonAll();
    expect(first.aborted).toBe(false);
    expect(second.aborted).toBe(true);
    expect(report).toHaveBeenCalledExactlyOnceWith({ name: 'Foo', urn: 'u:foo' });
  });

  it('reports nothing when nothing is in flight, and a second submit does not replace the first', () => {
    const report = vi.fn();
    const tracker = trackNodeRequests(() => ({ name: 'Foo', urn: 'u:foo' }), report);
    const first = new AbortController();
    const second = new AbortController();
    tracker.submit('move')({ controller: first });
    tracker.submit('move')({ controller: second });
    tracker.abandonAll();
    expect(first.signal.aborted).toBe(true);
    expect(second.signal.aborted).toBe(false);
    const idle = trackNodeRequests(() => ({ name: 'Foo', urn: 'u:foo' }), report);
    expect(idle.abandonAll()).toBe(false);
    expect(report).toHaveBeenCalledTimes(1);
  });
});
