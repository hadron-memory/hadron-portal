/**
 * portal#2710 F1 — at 390px a modified saved view's active tab squeezed to one
 * letter: the strip is `flex-1` beside three `shrink-0` buttons (Reset, Save,
 * + New view), and inside a `min-w-[14rem]` toolbar slot those buttons took
 * nearly all of it. jsdom has no layout, so the pin is the contract that
 * prevents it (the class contract only, not a layout measurement; the seeded
 * view is unmodified, so Reset and Save are not shown here): the strip keeps a floor (`min-w-[10rem]`) and the root wraps, so
 * the buttons drop to their own line instead of squeezing the tab.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import DialogTableHarness from '$lib/test/DialogTableHarness.svelte';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); });

const LIST_KEY = 'test:inner-layers';
const VIEWS_KEY = `hadron:views:v1:${LIST_KEY}`;
beforeEach(() => {
  localStorage.setItem(VIEWS_KEY, JSON.stringify([{
    id: 'v-default', listKey: LIST_KEY, name: 'A saved view with a long name', view: {},
    isDefault: true, createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z',
  }]));
});
afterEach(() => localStorage.removeItem(VIEWS_KEY));

describe('ViewTabs strip keeps its width at a phone viewport (portal#2710 F1)', () => {
  it('the tab strip has a width floor and the root may wrap its buttons to a second line', async () => {
    const m = mountComponent(DialogTableHarness as never, {} as never) as Mounted<Record<string, unknown>>;
    mounted.push(m);
    await tick(5);
    flushSync();
    const caret = document.querySelector<HTMLElement>('[aria-haspopup="menu"]')!;
    expect(caret).not.toBeNull(); // oracle: the active tab rendered
    const strip = document.querySelector<HTMLElement>('[data-testid="view-tabs-strip"]')!;
    const root = document.querySelector<HTMLElement>('[data-testid="view-tabs"]')!;
    expect(strip.className).toContain('overflow-x-auto');
    expect(strip.className).toContain('min-w-[10rem]');
    expect(root.className).toMatch(/(^|\s)flex-wrap(\s|$)/);
  });
});
