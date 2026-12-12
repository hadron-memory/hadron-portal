/**
 * portal#1403 — task-board search copy and live announcements (follow-up to
 * #1400/#1401, optional P3s). Pins: a grammatical loaded-count, ONE coherent
 * live region for count + cap + empty explanation, no-match copy that names the
 * active status scope and the escape, a cap notice that fits an absent search,
 * and a Clear that stays when no search is active. Count stays loaded-only.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import Harness from '$lib/test/fixtures/TaskBoardHarness.svelte';

const mounted: Mounted<any>[] = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); });
const row = (i: number) => ({
  id: `t${i}`, title: `Task ${i}`, parentTaskId: null, status: 'STARTED', queued: false, waitingOnChildren: false,
  source: null, owner: { id: 'u1', kind: 'USER', name: 'Test', urn: null }, assignee: null,
  startBy: null, createdAt: '2026-10-29T00:00:00Z', updatedAt: null, tags: [],
});
const data = (over: Record<string, unknown> = {}, tasks = 3) => ({
  app: { id: 'app-1', name: 'Team', urn: 'hrn:app:acme.com:team', organizationId: null },
  view: 'board', filter: 'ended', text: 'needle', boardLimit: 200, loadedAt: '2026-10-29T00:00:00Z', impersonating: null,
  board: { kind: 'ok', value: { tasks: Array.from({ length: tasks }, (_, i) => row(i)) } }, ...over,
});
async function mount(over = {}, tasks = 3) {
  const m = mountComponent(Harness as never, { initial: data(over, tasks) } as never) as Mounted<any>;
  mounted.push(m); await tick(4); return m;
}
const live = (m: Mounted<any>) => [...m.target.querySelectorAll('[role=status]')];
const text = (m: Mounted<any>) => m.target.textContent ?? '';

describe('loaded-count wording (portal#1403)', () => {
  it.each([[0, 'Tasks shown: 0'], [1, 'Tasks shown: 1'], [3, 'Tasks shown: 3']])('%i row(s) read "%s", never "1 tasks shown"', async (n, copy) => {
    const m = await mount({}, n);
    expect(text(m)).toContain(copy);
    expect(text(m)).not.toMatch(/\d+ tasks shown/);
  });
  // portal#3092: the server counts now (agentTasksPage), so a paged board states the range of its total.
  it('past one page, names the range it shows and the server’s total', async () => {
    const m = mountComponent(Harness as never, { initial: data({ board: { kind: 'ok', value: { tasks: Array.from({ length: 50 }, (_, i) => row(i)), total: 230, hasMore: true, page: 1, pageSize: 50 } } }) } as never) as Mounted<any>;
    mounted.push(m); await tick(4);
    expect(text(m)).toContain('Tasks shown: 1–50 of 230');
  });
});

describe('one coherent live region (portal#1403)', () => {
  // portal#1415 P2 fix: the open-by-handle hint is a SECOND, persistent
  // status region beside the search box (empty until a whole handle is typed,
  // so it announces nothing here) — the count/cap/empty trio's one-region
  // guarantee is about the region that carries the count, not the whole page.
  const countRegions = (m: Mounted<any>) => live(m).filter((r) => /Tasks shown/.test(r.textContent ?? ''));

  it('count and empty explanation share ONE status region', async () => {
    const m = await mount({}, 0);
    expect(countRegions(m)).toHaveLength(1);
    const t = countRegions(m)[0].textContent!;
    expect(t).toContain('Tasks shown: 0');
    expect(t).toContain('No matching tasks');
  });
  it('a plain loaded board announces through one region too', async () => {
    const m = await mount({}, 3);
    expect(countRegions(m)).toHaveLength(1);
    expect(countRegions(m)[0].textContent).toContain('Tasks shown: 3');
  });
  it('the empty explanation is still visible and findable by its marker', async () => {
    const m = await mount({}, 0);
    expect(m.target.querySelector('[data-empty]')?.textContent).toContain('No matching tasks');
  });
});

describe('no-match copy names the scope and the way out (portal#1403)', () => {
  it.each([['ended', 'Ended'], ['all', 'All'], ['backlog', 'Backlog']])('search on %s names "%s", Clear and the status', async (filter, label) => {
    const m = await mount({ filter }, 0);
    const copy = m.target.querySelector('[data-empty]')!.textContent!;
    expect(copy).toContain(label);
    expect(copy).toMatch(/clear the search/i);
    expect(copy).toMatch(/change the status/i);
  });
  it('writes the search text nowhere in that copy (no echo, no injection surface)', async () => {
    const m = await mount({ text: '<img src=x onerror=alert(1)>' }, 0);
    expect(m.target.querySelector('[data-empty]')!.textContent).not.toContain('onerror');
    expect(m.target.querySelector('[data-empty] img')).toBeNull();
  });
  it('keeps the no-search empty copy and the narrow-filter copy as they were', async () => {
    expect((await mount({ text: '', filter: 'active' }, 0)).target.querySelector('[data-empty]')!.textContent).toContain('No active tasks.');
    expect((await mount({ text: '', tags: ['x'] }, 0)).target.querySelector('[data-empty]')!.textContent).toContain('No tasks match these filters.');
  });
});

describe('no cap notice (portal#3092)', () => {
  // The first-200 cap and its "There may be more" notice are gone: the board pages past 200.
  it('a full page says nothing about a cap', async () => {
    const m = await mount({ text: '' }, 50);
    expect(text(m)).not.toContain('There may be more');
  });
});

describe('Clear with no active search (portal#1403)', () => {
  it('stays: it still resets the draft and the narrow filters, so it is a needed escape', async () => {
    const m = await mount({ text: '' }, 3);
    const clear = [...m.target.querySelectorAll('a')].find((a) => a.textContent === 'Clear')!;
    expect(clear).toBeTruthy();
    const url = new URL(clear.href);
    expect(url.searchParams.get('text')).toBeNull();
    expect(url.searchParams.get('tags')).toBeNull();
    expect(url.searchParams.get('overdue')).toBeNull();
  });
});
