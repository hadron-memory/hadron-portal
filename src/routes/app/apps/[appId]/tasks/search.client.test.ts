import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import Harness from '$lib/test/fixtures/TaskBoardHarness.svelte';
import { localStorageViewStore } from '$lib/table/localStorageViewStore';

const mounted: Mounted<any>[] = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); localStorage.clear(); });
const data = (over: Record<string, unknown> = {}) => ({
  app: { id: 'app-1', name: 'Team', urn: 'hrn:app:acme.com:team', organizationId: null },
  view: 'board', filter: 'all', text: 'description-needle', boardLimit: 200, loadedAt: '2026-10-29T00:00:00Z', impersonating: null,
  board: { kind: 'ok', value: { capped: false, tasks: Array.from({ length: 130 }, (_, i) => ({
    id: `t${i}`, title: `Task ${i}`, parentTaskId: null, status: 'STARTED', queued: false, waitingOnChildren: false,
    source: null, owner: { id: 'u1', kind: 'USER', name: 'Test', urn: null }, assignee: null,
    startBy: null, createdAt: '2026-10-29T00:00:00Z', updatedAt: null, tags: [],
  })) } }, ...over,
});
async function mount(over = {}) {
  const m = mountComponent(Harness as never, { initial: data(over) } as never) as Mounted<any>;
  mounted.push(m); await tick(4); return m;
}
const button = (m: Mounted<any>, text: string) => [...m.target.querySelectorAll('button')].find(b => b.textContent?.trim() === text)!;

describe('Overdue where it cannot match (portal#1427, Uma #48051)', () => {
  const box = (m: Mounted<any>) => m.target.querySelector<HTMLInputElement>('input[name=overdue]')!;
  it('stays focusable but cannot be checked in Ended or Backlog', async () => {
    for (const filter of ['ended', 'backlog']) {
      const m = await mount({ filter, text: '' });
      box(m).focus();
      expect(document.activeElement === box(m) || m.target.contains(document.activeElement)).toBe(true);
      box(m).click(); await tick(2);
      expect(box(m).checked).toBe(false);
      expect(box(m).getAttribute('aria-disabled')).toBe('true');
    }
  });
  it('is an ordinary checkbox in Active, Queued and All', async () => {
    for (const filter of ['active', 'queued', 'all']) {
      const m = await mount({ filter, text: '' });
      box(m).click(); await tick(2);
      expect(box(m).checked).toBe(true);
    }
  });
});

describe('task board native search', () => {
  it('renders only one search, preserves status, uses native GET and encodes clear/status links', async () => {
    const m = await mount({ text: '%_\\ &+' });
    // One search (the DataTable's own is off); the only other text field is the tag list (portal#1427).
    expect([...m.target.querySelectorAll<HTMLInputElement>('input[type=search],input[type=text]')].map((i) => i.name)).toEqual(['text', 'tags']);
    const f = m.target.querySelector('form')!;
    expect(f.method).toBe('get'); expect(f.hasAttribute('data-sveltekit-reload')).toBe(true);
    expect(f.querySelector<HTMLInputElement>('[name=status]')!.value).toBe('all');
    expect(f.querySelector<HTMLInputElement>('[name=view]')!.value).toBe('board');
    const ended = [...m.target.querySelectorAll('a')].find(a => a.textContent === 'Ended')!;
    const url = new URL(ended.href);
    expect(url.searchParams.get('text')).toBe('%_\\ &+');
    expect(url.searchParams.get('status')).toBe('ended');
    expect(ended.hasAttribute('data-sveltekit-reload')).toBe(true);
    const clear = [...m.target.querySelectorAll('a')].find(a => a.textContent === 'Clear')!;
    expect(new URL(clear.href).searchParams.has('text')).toBe(false);
    expect(new URL(clear.href).searchParams.get('status')).toBe('all');
  });
  it('trims before submit, keeps blank usable, and refuses over 200 UTF-16 units without truncating', async () => {
    const m = await mount();
    const f = m.target.querySelector('form')!;
    const input = f.querySelector<HTMLInputElement>('[name=text]')!;
    input.value = '  '+ '😀'.repeat(100)+'  ';
    expect(f.dispatchEvent(new Event('submit', { cancelable: true }))).toBe(true);
    expect(new FormData(f).get('text')).toBe('😀'.repeat(100));
    input.value += 'a';
    expect(f.dispatchEvent(new Event('submit', { cancelable: true }))).toBe(false);
    expect(input.value.length).toBe(201); expect(input.validationMessage).toContain('1 to 200');
    input.value = '  '; input.dispatchEvent(new Event('input'));
    expect(f.dispatchEvent(new Event('submit', { cancelable: true }))).toBe(true);
    expect(new FormData(f).get('text')).toBe('');
    expect(input.disabled).toBe(false);
  });
  // portal#3092: the server pager is the only pagination; the table's own footer and rows-per-page control are off.
  it('has no local rows-per-page control, and shows every row of a server page', async () => {
    const m = await mount({ board: { kind: 'ok', value: { tasks: data().board.value.tasks.slice(0, 50), total: 130, hasMore: true, page: 1, pageSize: 50 } } });
    expect(m.target.querySelector('[data-testid=table-footer]')).toBeNull();
    expect(m.target.querySelector('select[aria-label*="per page" i], select[aria-label*="rows" i]')).toBeNull();
    expect(m.target.querySelectorAll('tbody tr')).toHaveLength(50);
  });
  // portal#3112: the old local-pager tests started from page 1 of one big slice; these start from a later SERVER page.
  const laterPage = (over: Record<string, unknown> = {}) => data({
    board: { kind: 'ok', value: { tasks: data().board.value.tasks.slice(0, 50), total: 230, hasMore: true, page: 3, pageSize: 50 } }, ...over,
  });
  it('from a later server page, search, clear and the status buckets start again at page 1', async () => {
    const m = await mount(laterPage({ text: 'needle' }));
    expect(m.target.textContent).toContain('Page 3 of 5');
    const f = m.target.querySelector('form')!;
    expect(f.querySelector('[name=page]')).toBeNull();
    for (const label of ['Clear', 'Ended']) {
      const a = [...m.target.querySelectorAll('a')].find((x) => x.textContent === label)!;
      expect(new URL(a.href).searchParams.has('page')).toBe(false);
    }
  });
  it('from a later server page, the pager links keep the filters and move one page', async () => {
    const m = await mount(laterPage({ text: 'needle' }));
    const hrefs = Object.fromEntries(['Previous page', 'Next page'].map((l) => [l, new URL([...m.target.querySelectorAll('a')].find((x) => x.textContent === l)!.href)]));
    expect(hrefs['Previous page'].searchParams.get('page')).toBe('2');
    expect(hrefs['Next page'].searchParams.get('page')).toBe('4');
    for (const u of Object.values(hrefs)) { expect(u.searchParams.get('text')).toBe('needle'); expect(u.searchParams.get('status')).toBe('all'); }
  });
  it('from a later server page, an App change or a refresh shows the rows it was given', async () => {
    const rows = (tag: string) => data().board.value.tasks.slice(0, 50).map((t: any, i: number) => ({ ...t, id: `${tag}${i}`, title: `${tag} row ${i}` }));
    const page = (tag: string, over: Record<string, unknown> = {}) => laterPage({ board: { kind: 'ok', value: { tasks: rows(tag), total: 230, hasMore: true, page: 3, pageSize: 50 } }, ...over });
    const titles = (m: { target: Element }) => [...m.target.querySelectorAll('tbody tr')].map((r) => r.querySelector('a[title]')?.getAttribute('title'));
    const expected = (tag: string) => Array.from({ length: 50 }, (_, i) => `${tag} row ${i}`);
    const m = await mount(page('first'));
    expect(titles(m)).toEqual(expected('first'));
    (m.instance.navigate as (next: unknown) => void)(page('other', { app: { id: 'app-2', name: 'Other', urn: 'hrn:app:acme.com:other', organizationId: null } })); await tick(3);
    expect(titles(m)).toEqual(expected('other'));
    expect(m.target.textContent).not.toContain('first row 0');
    expect(m.target.textContent).toContain('Page 3 of 5');
    (m.instance.navigate as (next: unknown) => void)(page('fresh', { app: { id: 'app-2', name: 'Other', urn: 'hrn:app:acme.com:other', organizationId: null }, loadedAt: '2026-10-29T01:00:00Z' })); await tick(3);
    expect(titles(m)).toEqual(expected('fresh'));
    expect(m.target.textContent).not.toContain('other row 0');
    expect(m.target.textContent).toContain('Page 3 of 5');
  });
  it('names an unlisted worker in the owner and assignee pickers as a worker (portal#3112)', async () => {
    const m = await mount({ owner: 'worker:gone1', assignee: 'worker:gone2', candidates: { workers: [], people: [], peopleWithheld: false, peopleFailed: false } });
    const sel = (id: string) => m.target.querySelector<HTMLSelectElement>(`#${id}`)!;
    expect(sel('task-board-owner').selectedOptions[0].textContent).toBe('Worker gone1');
    expect(sel('task-board-assignee').selectedOptions[0].textContent).toBe('Worker gone2');
    expect(sel('task-board-owner').value).toBe('worker:gone1');
  });
  // portal#3135: a closed picker clips its END, so with a real 32-character id the kind must lead.
  it('leads with the word Worker for a full-length id, in both pickers', async () => {
    const owner = 'a'.repeat(32), assignee = 'b'.repeat(32);
    const m = await mount({ owner: `worker:${owner}`, assignee: `worker:${assignee}`, candidates: { workers: [], people: [], peopleWithheld: false, peopleFailed: false } });
    const text = (id: string) => m.target.querySelector<HTMLSelectElement>(`#${id}`)!.selectedOptions[0].textContent;
    expect(text('task-board-owner')).toBe(`Worker ${owner}`);
    expect(text('task-board-assignee')).toBe(`Worker ${assignee}`);
  });
  it('does not apply a legacy saved local filter over server description matches', async () => {
    const saved = await localStorageViewStore.create('app-tasks:board', 'Legacy', { globalFilter: 'unmatchable-title' } as never);
    await localStorageViewStore.setDefault('app-tasks:board', saved.id);
    const m = await mount();
    // Open the table controls so ViewTabs restores the default view.
    const toggle = m.target.querySelector<HTMLButtonElement>('[aria-expanded]')!;
    toggle.click(); await tick(6);
    expect(m.target.textContent).toContain('Legacy');
    expect(m.target.querySelectorAll('tbody tr').length).toBeGreaterThan(0);
    expect(m.target.textContent).toContain('Task 0');
  });
  it('keeps no matches, guidance, failure and concealment distinct', async () => {
    const m = await mount({ board: { kind: 'ok', value: { tasks: [], capped: false } } });
    expect(m.target.textContent).toContain('No matching tasks with status All.');
    expect(m.target.textContent).toContain('Tasks shown: 0');
    expect(m.target.textContent).not.toContain('There may be more');
    (m.instance.navigate as (next: unknown) => void)(data({ board: { kind: 'invalid-search' } })); await tick(2);
    expect(m.target.querySelector('[role=alert]')?.textContent).toContain('1 to 200');
    expect(m.target.textContent).not.toContain('No matching');
    (m.instance.navigate as (next: unknown) => void)(data({ board: { kind: 'failed' } })); await tick(2);
    expect(m.target.textContent).toContain('Couldn’t load tasks.');
    (m.instance.navigate as (next: unknown) => void)(data({ board: { kind: 'not-participant' } })); await tick(2);
    expect(m.target.textContent).toContain('You don’t take part'); expect(m.target.querySelector('form')).toBeNull();
  });
});

// portal#3133 guard: the URL still wins over an unsubmitted pick whenever the page's data is replaced.
describe('party pickers follow the URL after mount (portal#3133)', () => {
  const candidates = { workers: [{ id: 'w1', name: 'Dara', role: null, urn: null }, { id: 'w2', name: 'Iris', role: null, urn: null }], people: [], peopleWithheld: false, peopleFailed: false };
  it('drops an unsubmitted pick on a refresh and empties on Clear', async () => {
    const m = await mount({ owner: 'worker:w1', candidates });
    const owner = () => m.target.querySelector<HTMLSelectElement>('#task-board-owner')!;
    const go = async (next: Record<string, unknown>) => { (m.instance.navigate as (n: unknown) => void)(data(next)); await tick(3); };
    owner().value = 'worker:w2'; owner().dispatchEvent(new Event('change', { bubbles: true })); await tick(2);
    expect(owner().value).toBe('worker:w2');
    await go({ owner: 'worker:w1', candidates, loadedAt: '2026-10-29T01:00:00Z' });
    expect(owner().value).toBe('worker:w1');
    await go({ candidates });
    expect(owner().value).toBe('');
  });
});
