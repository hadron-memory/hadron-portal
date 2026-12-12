/**
 * #3116 — the saved-view modified marker said "unsaved changes" only through a
 * `title` on a bare bullet. The state has to be text that assistive technology
 * reads, and an unmodified view must show and announce nothing.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import DialogTableHarness from '$lib/test/DialogTableHarness.svelte';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
const LIST_KEY = 'test:inner-layers';
const VIEWS_KEY = `hadron:views:v1:${LIST_KEY}`;
beforeEach(() => {
  localStorage.setItem(VIEWS_KEY, JSON.stringify([{
    id: 'v-default', listKey: LIST_KEY, name: 'Mine', view: {},
    isDefault: true, createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z',
  }]));
});
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  localStorage.clear();
});

async function mountTabs() {
  const m = mountComponent(DialogTableHarness as never, {} as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await tick(5);
  flushSync();
  return document.querySelector<HTMLElement>('[data-testid="view-tabs-strip"]')!;
}

/** The text a screen reader is given: everything not inside an aria-hidden node. */
function spokenText(el: Element): string {
  const copy = el.cloneNode(true) as Element;
  copy.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove());
  return copy.textContent!.replace(/\s+/g, ' ').trim();
}

async function modify() {
  const sort = [...document.querySelectorAll<HTMLElement>('th')].find((h) => h.textContent!.includes('Name'))!;
  sort.click();
  await tick(5);
  flushSync();
}

describe('ViewTabs modified marker (#3116)', () => {
  it('an unmodified view shows no marker and says nothing about changes', async () => {
    const strip = await mountTabs();
    expect(strip.textContent).toContain('Mine'); // oracle: the active tab rendered
    expect(strip.textContent).not.toContain('•');
    expect(spokenText(strip)).not.toContain('Unsaved changes');
  });

  it('a modified view says "Unsaved changes" as text and hides the bullet from it', async () => {
    const strip = await mountTabs();
    await modify();
    expect(strip.textContent).toContain('•'); // oracle: the sort made the view modified
    expect(spokenText(strip)).toContain('Unsaved changes');
    expect(spokenText(strip)).not.toContain('•');
  });
});
