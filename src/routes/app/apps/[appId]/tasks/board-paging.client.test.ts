/**
 * portal#3092 — the board's owner and assignee filters, paging past the first 200, the
 * blocked-flag column and the "sorted within this page" note.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import Harness from '$lib/test/fixtures/TaskBoardHarness.svelte';

const mounted: Mounted<any>[] = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); });
const row = (i: number, over: Record<string, unknown> = {}) => ({
  id: `t${i}`, handle: `AT0.${i}`, title: `Task ${i}`, parentTaskId: null, status: 'STARTED', queued: false, waitingOnChildren: false,
  blocked: false, source: null, owner: { id: 'u1', kind: 'USER', name: 'Test', urn: null }, assignee: null,
  startBy: null, createdAt: '2026-10-29T00:00:00Z', updatedAt: null, tags: [], ...over,
});
const candidates = {
  workers: [{ id: 'w1', name: 'Dara', role: 'eng', urn: 'hrn:worker:acme.com:team:dara' }],
  people: [{ id: 'u9', handle: 'ana', name: 'Ana' }],
  peopleWithheld: false, peopleFailed: false,
};
const data = (over: Record<string, unknown> = {}, value: Record<string, unknown> = {}) => ({
  app: { id: 'app-1', name: 'Team', urn: 'hrn:app:acme.com:team', organizationId: null },
  view: 'board', filter: 'all', text: '', loadedAt: '2026-10-29T00:00:00Z', impersonating: null, candidates,
  board: { kind: 'ok', value: { tasks: [row(1), row(2, { blocked: true })], total: 2, hasMore: false, page: 1, pageSize: 50, ...value } }, ...over,
});
async function mount(over = {}, value = {}) {
  const m = mountComponent(Harness as never, { initial: data(over, value) } as never) as Mounted<any>;
  mounted.push(m); await tick(4); return m;
}
const form = (m: Mounted<any>) => m.target.querySelector('form[method=GET]') as HTMLFormElement;
const submitted = (m: Mounted<any>) => [...new FormData(form(m)).entries()].map(([k, v]) => [k, String(v)]);
const text = (m: Mounted<any>) => m.target.textContent ?? '';
const hrefs = (m: Mounted<any>) => [...m.target.querySelectorAll('a')].map((a) => ({ text: a.textContent?.trim(), href: a.getAttribute('href') ?? '' }));

describe('owner and assignee filters', () => {
  it.each(['owner', 'assignee'])('%s is a picker of the App’s workers and people, with Anyone first', async (name) => {
    const m = await mount();
    const select = form(m).querySelector(`select[name=${name}]`) as HTMLSelectElement;
    expect(select, `${name} picker`).not.toBeNull();
    expect(form(m).querySelector(`input[type=text][name=${name}]`)).toBeNull(); // never a free-text id
    const values = [...select.options].map((o) => o.value);
    expect(values[0]).toBe('');
    expect(select.options[0].textContent).toMatch(/Anyone/);
    expect(values).toContain('worker:w1');
    expect(values).toContain('user:u9');
    expect(select.querySelector('optgroup[label=Workers]')).not.toBeNull();
    expect(select.querySelector('optgroup[label=People]')).not.toBeNull();
  });

  it('labels each by what it filters, in plain words', async () => {
    const m = await mount();
    const labels = [...form(m).querySelectorAll('label')].map((l) => l.textContent?.trim());
    expect(labels).toContain('Owner');
    expect(labels).toContain('Assignee');
  });

  it('shows the filter in effect, and submits it with the rest of the form', async () => {
    const m = await mount({ owner: 'worker:w1', assignee: 'user:u9' });
    expect((form(m).querySelector('select[name=owner]') as HTMLSelectElement).value).toBe('worker:w1');
    expect(submitted(m)).toEqual(expect.arrayContaining([['owner', 'worker:w1'], ['assignee', 'user:u9']]));
  });

  it('a party the lists do not hold (a person typed in "Someone else…") stays selected with their handle', async () => {
    const m = await mount({ owner: 'user:zed' });
    expect((form(m).querySelector('select[name=owner]') as HTMLSelectElement).value).toBe('other');
    expect((form(m).querySelector('input[name=ownerOther]') as HTMLInputElement).value).toBe('zed');
  });

  it('they count as narrowing: the empty board says Clear removes them', async () => {
    const m = await mount({ owner: 'worker:w1' }, { tasks: [], total: 0 });
    expect(m.target.querySelector('[data-empty]')!.textContent).toMatch(/No tasks match these filters\. Clear removes them\./);
  });

  it('the status links keep the owner and the assignee', async () => {
    const m = await mount({ owner: 'worker:w1', assignee: 'user:u9', filter: 'active' });
    const link = hrefs(m).find((h) => h.text === 'Ended')!;
    const p = new URL(link.href, 'http://x').searchParams;
    expect(p.get('owner')).toBe('worker:w1');
    expect(p.get('assignee')).toBe('user:u9');
  });
});

describe('a party the lists do not hold (review F1)', () => {
  it.each(['owner', 'assignee'])('a worker missing from the roster stays a worker on resubmit (%s)', async (name) => {
    const m = await mount({ [name]: 'worker:w-gone', candidates: { workers: [], people: [], peopleWithheld: false, peopleFailed: false } });
    const sent = submitted(m);
    expect(sent).toContainEqual([name, 'worker:w-gone']);
    expect(sent.map(([k]) => k)).not.toContain(`${name}Other`);
  });
  it('a person the lists do not hold is sent as a person', async () => {
    const m = await mount({ owner: 'user:zed' });
    expect(submitted(m)).toEqual(expect.arrayContaining([['owner', 'other'], ['ownerOther', 'zed']]));
  });
});

describe('one pager (review F4)', () => {
  it('the table draws no rows-per-page control or page buttons of its own', async () => {
    const m = await mount({}, { tasks: Array.from({ length: 50 }, (_, i) => row(i)), total: 230, hasMore: true, page: 1 });
    expect(m.target.querySelector('[data-testid=table-footer]')).toBeNull();
    expect(m.target.querySelectorAll('tbody tr')).toHaveLength(50);
  });
});

describe('paging', () => {
  const page2 = { total: 230, hasMore: true, page: 2 };
  it('says which rows these are, of how many', async () => {
    const m = await mount({}, { ...page2, tasks: Array.from({ length: 50 }, (_, i) => row(i)) });
    expect(text(m)).toMatch(/51.{1,3}100 of 230/);
  });
  it('links to the previous and next page, keeping every filter', async () => {
    const m = await mount({ owner: 'worker:w1', text: 'ship', tags: ['ops'] }, { ...page2, tasks: [row(1)] });
    const next = new URL(hrefs(m).find((h) => /^Next page/.test(h.text ?? ''))!.href, 'http://x').searchParams;
    expect(next.get('page')).toBe('3');
    expect(next.get('owner')).toBe('worker:w1');
    expect(next.get('text')).toBe('ship');
    expect(next.get('tags')).toBe('ops');
    const prev = new URL(hrefs(m).find((h) => /^Previous page/.test(h.text ?? ''))!.href, 'http://x').searchParams;
    expect(prev.has('page')).toBe(false); // page 1 is the plain link
    expect(prev.get('owner')).toBe('worker:w1');
  });
  it('has no Next on the last page and no Previous on the first', async () => {
    const last = await mount({}, { total: 230, hasMore: false, page: 5, tasks: [row(1)] });
    expect(hrefs(last).some((h) => /^Next page/.test(h.text ?? ''))).toBe(false);
    expect(hrefs(last).some((h) => /^Previous page/.test(h.text ?? ''))).toBe(true);
    const first = await mount({}, { total: 230, hasMore: true, page: 1, tasks: [row(1)] });
    expect(hrefs(first).some((h) => /^Previous page/.test(h.text ?? ''))).toBe(false);
  });
  it('one page of results shows no pager and no sort note', async () => {
    const m = await mount();
    expect(hrefs(m).some((h) => /(Next|Previous) page/.test(h.text ?? ''))).toBe(false);
    expect(text(m)).not.toContain('Sorted within this page');
  });
  it('more than one page: one muted line says the sort covers this page only', async () => {
    const m = await mount({}, { ...page2, tasks: [row(1)] });
    expect(text(m).match(/Sorted within this page/g)).toHaveLength(1);
  });
  it('the form submits no page, so a new filter starts at page 1', async () => {
    const m = await mount({}, { ...page2, tasks: [row(1)] });
    expect(submitted(m).map(([k]) => k)).not.toContain('page');
  });
});

describe('blocked column', () => {
  it('is a column of its own, shown by default', async () => {
    const m = await mount();
    const headers = [...m.target.querySelectorAll('th')].map((h) => h.textContent?.trim());
    expect(headers.some((h) => /^Blocked/.test(h ?? ''))).toBe(true);
  });
  it('reads Blocked for a blocked task and a dash for one that is not', async () => {
    const m = await mount();
    const index = [...m.target.querySelectorAll('th')].findIndex((h) => /^Blocked/.test(h.textContent?.trim() ?? ''));
    const cells = [...m.target.querySelectorAll('tbody tr')].map((tr) => tr.querySelectorAll('td')[index]?.textContent?.trim());
    expect(cells).toContain('Blocked');
    expect(cells).toContain('—');
  });
  it('is a flag, never a status bucket', async () => {
    const m = await mount();
    expect([...m.target.querySelectorAll('nav a')].map((a) => a.textContent?.trim())).not.toContain('Blocked');
  });
});
