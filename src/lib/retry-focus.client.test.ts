/** portal#3074: RetryFocus on its own, with a read that has no guard of its own (the surfaces' reads are idempotent). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { tick } from 'svelte';
import { RetryFocus, firstShown, firstShownOf } from './retry-focus.svelte';

const made: HTMLElement[] = [];
afterEach(() => { while (made.length) made.pop()!.remove(); });
const el = (tag = 'button') => { const e = document.createElement(tag); document.body.append(e); made.push(e); return e; };

describe('RetryFocus', () => {
  it('a second run while one is in flight does not start another read', async () => {
    const rf = new RetryFocus();
    const button = el();
    let reads = 0;
    let release!: () => void;
    const read = () => { reads++; return new Promise<void>((r) => (release = r)); };
    const first = rf.run(button, read, () => null, () => null);
    expect(rf.isPending()).toBe(true);
    expect(rf.ariaDisabled()).toBe('true');
    await rf.run(button, read, () => null, () => null);
    expect(reads).toBe(1);
    release();
    await first;
    expect(rf.isPending()).toBe(false);
    expect(rf.ariaDisabled()).toBeUndefined();
  });

  it('is pending only for its own key', async () => {
    const rf = new RetryFocus();
    let release!: () => void;
    const run = rf.run(el(), () => new Promise<void>((r) => (release = r)), () => null, () => null, 'conv:a');
    expect(rf.isPending('conv:a')).toBe(true);
    expect(rf.isPending('conv:b')).toBe(false);
    expect(rf.ariaDisabled('conv:b')).toBeUndefined();
    release();
    await run;
  });

  it('focuses the target once the control is gone, and makes a non-focusable target focusable', async () => {
    const rf = new RetryFocus();
    const button = el();
    const target = el('div');
    button.focus();
    await rf.run(button, async () => { button.remove(); await tick(); }, () => target, () => null);
    expect(target.getAttribute('tabindex')).toBe('-1');
    expect(document.activeElement).toBe(target);
  });

  it('a read for one key does not block another key', async () => {
    const rf = new RetryFocus();
    const gates: Record<string, () => void> = {};
    const reads: string[] = [];
    const go = (key: string) => rf.run(el(), () => { reads.push(key); return new Promise<void>((r) => (gates[key] = r)); }, () => null, () => null, key);
    const a = go('a');
    const b = go('b');
    expect(reads).toEqual(['a', 'b']);
    expect(rf.isPending('a') && rf.isPending('b')).toBe(true);
    await go('a');
    expect(reads).toEqual(['a', 'b']);
    gates.a(); gates.b();
    await Promise.all([a, b]);
    expect(rf.pending).toBe(false);
  });

  it('a surface invalidated while an asynchronous target lookup waits is never handed focus', async () => {
    const rf = new RetryFocus();
    const button = el();
    const target = el('a');
    let finish!: () => void;
    const run = rf.run(
      button,
      async () => { button.remove(); },
      () => new Promise<HTMLElement>((r) => { finish = () => r(target); }),
      () => null,
    );
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
    rf.invalidate();
    finish();
    await run;
    expect(document.activeElement).not.toBe(target);
  });

  it('invalidate drops the pending state and the old read never moves focus', async () => {
    const rf = new RetryFocus();
    const button = el();
    const target = el('div');
    button.focus();
    let release!: () => void;
    const run = rf.run(button, async () => { await new Promise<void>((r) => (release = r)); button.remove(); }, () => target, () => null, 'k');
    expect(rf.isPending('k')).toBe(true);
    rf.invalidate();
    expect(rf.isPending('k')).toBe(false);
    // The replacement surface can retry the same key meanwhile; the old read finishing must not clear that.
    let release2!: () => void;
    const second = rf.run(el(), () => new Promise<void>((r) => (release2 = r)), () => null, () => null, 'k');
    release();
    await run;
    expect(rf.isPending('k')).toBe(true);
    expect(document.activeElement).not.toBe(target);
    release2();
    await second;
    expect(rf.isPending('k')).toBe(false);
  });

  it('focus the reader moved elsewhere, then removed, is not taken back', async () => {
    const rf = new RetryFocus();
    const button = el();
    const other = el();
    const target = el('div');
    button.focus();
    let release!: () => void;
    const run = rf.run(button, async () => { await new Promise<void>((r) => (release = r)); other.remove(); button.remove(); }, () => target, () => null);
    other.focus();
    release();
    await run;
    expect(document.activeElement).not.toBe(target);
  });

  it('falls back to the region when the target cannot take focus', async () => {
    const rf = new RetryFocus();
    const button = el();
    const hidden = el('a');
    hidden.setAttribute('href', '#x');
    hidden.focus = () => {}; // a link in a collapsed pane: focus() does nothing
    const region = el('div');
    button.focus();
    await rf.run(button, async () => { button.remove(); await tick(); }, () => hidden, () => region);
    expect(document.activeElement).toBe(region);
  });

  it('focus that leaves the control and comes back before the read ends is still the control\'s', async () => {
    const rf = new RetryFocus();
    const button = el();
    const other = el();
    const target = el('div');
    button.focus();
    let release!: () => void;
    const run = rf.run(button, async () => { await new Promise<void>((r) => (release = r)); button.remove(); }, () => target, () => null);
    other.focus();
    button.focus();
    release();
    await run;
    expect(document.activeElement).toBe(target);
  });

  it('firstShown skips a hidden match and takes the visible one', () => {
    const root = el('div');
    const hidden = document.createElement('a');
    const shown = document.createElement('a');
    hidden.className = shown.className = 'x';
    root.append(hidden, shown);
    hidden.checkVisibility = () => false;
    shown.checkVisibility = () => true;
    expect(firstShown(root, 'a.x')).toBe(shown);
    expect(firstShown(null, 'a.x')).toBeNull();
  });

  it('focus assigned during the final render is the reader\'s, not the handoff\'s', async () => {
    const rf = new RetryFocus();
    const button = el();
    const other = el();
    const target = el('div');
    button.focus();
    await rf.run(button, async () => { button.remove(); queueMicrotask(() => other.focus()); }, () => target, () => null);
    expect(document.activeElement).toBe(other);
  });

  it('a Retry activated without focus (Safari mouse click) still moves focus on success', async () => {
    const rf = new RetryFocus();
    const button = el();
    const target = el('div');
    (document.activeElement as HTMLElement | null)?.blur();
    expect(document.activeElement).toBe(document.body);
    await rf.run(button, async () => { button.remove(); await tick(); }, () => target, () => null);
    expect(document.activeElement).toBe(target);
  });

  it('an explicit move to <body> is the reader leaving on a read: nothing is handed over when the control goes (portal#3134)', async () => {
    const rf = new RetryFocus();
    const button = el();
    const target = el('div');
    button.focus();
    await rf.run(button, async () => {
      document.body.tabIndex = -1; document.body.focus(); document.body.removeAttribute('tabindex');
      button.remove();
    }, () => target, () => null);
    expect(document.activeElement).toBe(document.body);
  });

  it('on a form write the same <body> focus is kit\'s reset: the control gets focus back', async () => {
    const rf = new RetryFocus();
    const button = el();
    const target = el('div');
    button.focus();
    await rf.run(button, async () => {
      document.body.tabIndex = -1; document.body.focus(); document.body.removeAttribute('tabindex');
    }, () => target, () => null, '', { keepControl: true });
    expect(document.activeElement).toBe(button);
  });

  it('firstShownOf prefers an earlier selector over document order', () => {
    const root = el('div');
    const row = document.createElement('a');
    row.className = 'row';
    const node = document.createElement('a');
    node.className = 'node';
    root.append(row, node);
    expect(firstShownOf(root, ['a.node', 'a.row'])).toBe(node);
    expect(firstShownOf(root, ['a.none', 'a.row'])).toBe(row);
    expect(firstShownOf(root, ['a.none'])).toBeNull();
  });
});
