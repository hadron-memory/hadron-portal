// #2789 — the mounted grants grid: an empty expiry and empty values each read as the dash, untitled.
import { describe, expect, it } from 'vitest';
import { mountComponent } from '$lib/test/mountComponent';
import Page from './+page.svelte';

const grant = (over: Record<string, unknown>) => ({
  id: 'g1', appId: 'app-1', action: 'node.read', holderKind: 'USER', holderId: 'u1', values: null,
  reason: 'because', startsAt: null, expiresAt: null, maxUses: null, useCount: 0,
  createdAt: '2026-01-01T00:00:00Z', activatedAt: null, revokedAt: null, allows: false, app: null,
  appStatus: 'unopenable', ...over,
});

/** What the cell under a column header shows, and every title inside it. */
function cellUnder(target: HTMLElement, header: string) {
  const heads = [...target.querySelectorAll('thead th')];
  const index = heads.findIndex((th) => th.textContent?.trim().startsWith(header));
  expect(index, header).toBeGreaterThanOrEqual(0);
  const td = target.querySelectorAll('tbody tr:first-child td')[index]!;
  return {
    text: td.textContent?.trim(),
    titles: [td, ...td.querySelectorAll('[title]')].map((el) => el.getAttribute('title') ?? ''),
  };
}

async function mount(over: Record<string, unknown>) {
  return mountComponent(Page as never, { data: { unavailable: false, grants: [grant(over)] } } as never);
}

describe('grants grid empty cells (#2789)', () => {
  it('shows the dash with no title for a null expiry and null values', async () => {
    const view = await mount({});
    for (const header of ['Expires', 'Values']) {
      const cell = cellUnder(view.target, header);
      expect(cell.text, header).toBe('—');
      expect(cell.titles.filter(Boolean), header).toEqual([]);
    }
    view.unmount();
  });

  it('shows a real expiry and real values in those cells', async () => {
    const view = await mount({ expiresAt: '2026-03-01T00:00:00Z', values: { loc: 'a:b' } });
    expect(cellUnder(view.target, 'Expires').text).toContain('2026');
    expect(cellUnder(view.target, 'Values').text).toBe('loc: a:b');
    view.unmount();
  });
});
