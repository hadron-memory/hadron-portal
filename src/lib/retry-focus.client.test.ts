/** portal#3074: RetryFocus on its own, with a read that has no guard of its own (the surfaces' reads are idempotent). */
import { afterEach, describe, expect, it } from 'vitest';
import { tick } from 'svelte';
import { RetryFocus } from './retry-focus.svelte';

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
});
