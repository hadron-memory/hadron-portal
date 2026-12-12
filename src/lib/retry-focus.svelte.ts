import { tick } from 'svelte';
import { SvelteSet } from 'svelte/reactivity';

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
 * A form submit (portal#3111) passes `keepControl`: kit resets focus to <body> when it applies a successful action, so
 * the control can still be there and no longer focused, and focus goes back to it. A press elsewhere on the page while
 * the write ran counts as the reader leaving, even when it lands on nothing focusable.
 *
 * The surface renders its control while `status === 'error' || retry.pending`, so the control is not unmounted by the
 * `loading` state the read passes through, and binds `aria-disabled={retry.ariaDisabled()}`.
 */
export class RetryFocus {
  /** The keys of the reads in flight. One instance serves several items (one key each, e.g. a node loc), so a read for one
   *  item never blocks another item's Retry. */
  private active = new SvelteSet<string>();
  /** Bumped by `invalidate()`: a read that started under an older generation no longer owns the surface. */
  private generation = 0;

  /** A read for `key` is in flight (any read when no key is given). */
  isPending(key?: string): boolean {
    return key === undefined ? this.active.size > 0 : this.active.has(key);
  }

  /** Short for `isPending()`, for the common single-item surface. */
  get pending(): boolean {
    return this.active.size > 0;
  }

  ariaDisabled(key?: string): 'true' | undefined {
    return this.isPending(key) ? 'true' : undefined;
  }

  /**
   * The surface now shows something else (a new feed, another scope). Reads still in flight stop counting as pending and
   * never move focus: what they would focus belongs to the old surface.
   */
  invalidate(): void {
    this.generation++;
    this.active.clear();
  }

  /**
   * Run `read` for `control`. `target` and `region` are looked up AFTER the read has rendered, so they see the new DOM.
   */
  async run(
    control: HTMLElement,
    read: () => Promise<unknown>,
    target: () => MaybePromise<HTMLElement | null | undefined>,
    region: () => MaybePromise<HTMLElement | null | undefined>,
    key = '',
    { keepControl = false }: { keepControl?: boolean } = {},
  ): Promise<void> {
    if (this.active.has(key)) return;
    const generation = this.generation;
    this.active.add(key);
    // Focus the reader sent elsewhere while the read ran is theirs: a later removal of that element must not hand it back.
    // The listener stays on through the final render (`tick()`), so focus assigned there counts too.
    let movedAway = false;
    // Coming back to the control ends the departure: that focus is the control's again.
    // <body> taking focus is kit's reset after an action, never the reader's move.
    const onFocusIn = (e: FocusEvent) => { if (e.target !== document.body) movedAway = e.target !== control; };
    const onPointerDown = (e: Event) => { movedAway = !control.contains(e.target as Node); };
    document.addEventListener('focusin', onFocusIn);
    if (keepControl) document.addEventListener('pointerdown', onPointerDown, true);
    try {
      try {
        await read();
      } finally {
        if (generation === this.generation) this.active.delete(key);
      }
      await tick();
      if (generation !== this.generation || movedAway) return;
      // Still in the document: the read failed (or left the control), and it kept its own focus.
      if (control.isConnected && !keepControl) return;
      // Decide once, right before the handoff. Focus on <body> is eligible however Retry was activated: Safari does not
      // focus a button on a mouse click, and #3074 moves focus on success all the same. Focus anywhere else is the reader's.
      const at = document.activeElement;
      if (at && at !== document.body) return;
      // A target that cannot take focus (a link in a collapsed pane) is no target: fall through to the region.
      // A target may need the surface to change first (a row scrolled into a virtual window), so it can wait; the reader's
      // focus is checked again after the wait, and nothing has moved on their behalf before then. The control itself is the
      // first candidate while it is still in the document (a form submit that kept it, portal#3111).
      for (const find of [() => (control.isConnected ? control : null), target, region]) {
        const to = await find();
        // The surface may have been replaced while the lookup waited: its target belongs to the old one.
        if (generation !== this.generation || movedAway) return;
        const now = document.activeElement;
        if (now && now !== document.body) return;
        if (!to || !isShown(to)) continue;
        if (!to.hasAttribute('tabindex') && !isNativelyFocusable(to)) to.setAttribute('tabindex', '-1');
        to.focus();
        if (document.activeElement === to) return;
      }
    } finally {
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('pointerdown', onPointerDown, true);
    }
  }
}

type MaybePromise<T> = T | Promise<T>;

/** Never hand focus to something the reader cannot see. jsdom has no layout, so it reports everything shown. */
export function isShown(el: HTMLElement): boolean {
  return typeof el.checkVisibility === 'function' ? el.checkVisibility() : true;
}

/** The first element matching `selector` under `root` that is shown: a collapsed pane's hidden twin is skipped. */
export function firstShown(root: ParentNode | null | undefined, selector: string): HTMLElement | null {
  return [...(root?.querySelectorAll<HTMLElement>(selector) ?? [])].find(isShown) ?? null;
}

/** The first shown match of the first selector that has one: earlier selectors take priority over document order. */
export function firstShownOf(root: ParentNode | null | undefined, selectors: string[]): HTMLElement | null {
  for (const selector of selectors) {
    const found = firstShown(root, selector);
    if (found) return found;
  }
  return null;
}

function isNativelyFocusable(el: HTMLElement): boolean {
  return el.matches('a[href], button, input, select, textarea, summary, [tabindex]');
}
