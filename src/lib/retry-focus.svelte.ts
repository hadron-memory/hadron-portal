import { tick } from 'svelte';

/**
 * portal#3074 / #3079: one focus policy for a control that asks for a read again (Retry, Load more).
 *
 * - While the read runs the control stays MOUNTED and carries `aria-disabled="true"` (never `disabled`: the browser
 *   blurs a focused button that becomes disabled, which is the bug). A second activation does nothing.
 * - If the read fails the control is still there, and still focused.
 * - If the read succeeds and the control goes away, focus moves to the first item the read added; when it added none,
 *   to the surface's status region (given `tabindex="-1"` so it can take focus).
 * - Focus the reader moved elsewhere while the read ran is left where it is.
 *
 * The surface renders its control while `status === 'error' || retry.pending`, so the control is not unmounted by the
 * `loading` state the read passes through, and binds `aria-disabled={retry.ariaDisabled()}`.
 */
export class RetryFocus {
  /** The key of the read in flight, or null. One instance can serve several items (one key each, e.g. a node loc). */
  private activeKey = $state<string | null>(null);

  /** A read for `key` is in flight (any read when no key is given). */
  isPending(key?: string): boolean {
    return key === undefined ? this.activeKey !== null : this.activeKey === key;
  }

  /** Short for `isPending()`, for the common single-item surface. */
  get pending(): boolean {
    return this.activeKey !== null;
  }

  ariaDisabled(key?: string): 'true' | undefined {
    return this.isPending(key) ? 'true' : undefined;
  }

  /**
   * Run `read` for `control`. `target` and `region` are looked up AFTER the read has rendered, so they see the new DOM.
   */
  async run(
    control: HTMLElement,
    read: () => Promise<unknown>,
    target: () => HTMLElement | null | undefined,
    region: () => HTMLElement | null | undefined,
    key = '',
  ): Promise<void> {
    if (this.activeKey !== null) return;
    this.activeKey = key;
    let ownedFocus = false;
    try {
      await read();
      // The DOM may or may not have flushed the removal yet: a removed control that had focus leaves it on <body>.
      const at = document.activeElement;
      ownedFocus = at === control || (at === document.body && !control.isConnected);
    } finally {
      this.activeKey = null;
    }
    await tick();
    // Still in the document: the read failed (or left the control), and it kept its own focus.
    if (control.isConnected || !ownedFocus) return;
    const to = target() ?? region();
    if (!to) return;
    if (!to.hasAttribute('tabindex') && !isNativelyFocusable(to)) to.setAttribute('tabindex', '-1');
    to.focus();
  }
}

function isNativelyFocusable(el: HTMLElement): boolean {
  return el.matches('a[href], button, input, select, textarea, summary, [tabindex]');
}
