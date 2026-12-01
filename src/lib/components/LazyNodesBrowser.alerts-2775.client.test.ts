/**
 * portal#2775: the Nodes tab's three remaining alert regions follow the persistent-live-region law
 * (hrn:node:hadronmemory.com:hadron-portal:review:live-region-persistent-not-conditionally-mounted):
 * each exists EMPTY before the failure, holds its text DURING it, and is the SAME element after it.
 * A region inserted already populated is not reliably announced, so presence/absence pins nothing.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, wait, type Mounted } from '$lib/test/mountComponent';
import { announcedAlertText } from '$lib/test/announcedAlertText';
import LazyNodesBrowser from './LazyNodesBrowser.svelte';

const MEM = 'mem-1';
const node = (i: number, extra: Record<string, unknown> = {}) => ({
  id: `n${i}`, loc: `a:n${String(i).padStart(4, '0')}`, name: `Node ${i}`, description: null, nodeType: 'info', tags: [], memoryId: MEM,
  memory: { id: MEM, urn: 'hrn:mem:acme.com:m', name: 'M' }, hasNode: true, ...extra,
});
const key = (url: string) => url.replace(/^.*\/nodes\//, '');
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const FAIL = { failed: true };

let replies: Record<string, unknown[]>;
beforeEach(() => {
  replies = {};
  vi.stubGlobal('fetch', async (url: string) => json((replies[key(url)] ?? []).shift() ?? FAIL));
  try { window.localStorage.clear(); } catch { /* ignore */ }
});
const mounted: Array<{ unmount: () => void }> = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); vi.unstubAllGlobals(); });

async function mount() {
  const m = mountComponent(LazyNodesBrowser as never, { memoryId: MEM } as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await wait(5); flushSync();
  return m;
}
const settle = async () => { await wait(5); flushSync(); };
type M = Mounted<Record<string, unknown>>;
const region = (m: M, id: string) => m.target.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const click = async (b: Element | null | undefined) => { expect(b).toBeTruthy(); (b as HTMLElement).click(); await settle(); };
const folderRow = (m: M, loc: string) => [...m.target.querySelectorAll<HTMLAnchorElement>('[data-testid="tree-node"]')]
  .find((anchor) => anchor.title === loc)?.closest('li');

describe('LazyNodesBrowser: the remaining alert regions are persistent (portal#2775)', () => {
  it('flat mode: the failed region is mounted empty, holds the message and Retry during a failure, and is the same element after Retry', async () => {
    replies['page?offset=0'] = [{ rows: [node(0)], hasMore: true }];
    replies['page?offset=1'] = [FAIL, { rows: [node(1)], hasMore: false }];
    const m = await mount();

    const before = region(m, 'nodes-table-failed');
    expect(before, 'the region exists before any failure').toBeTruthy();
    expect(before!.getAttribute('role')).toBe('alert');
    expect(before!.textContent?.trim()).toBe('');
    expect(announcedAlertText(m.target)).toBeNull();

    await click([...m.target.querySelectorAll('button')].find((b) => /Load more nodes/.test(b.textContent ?? '')));
    expect(region(m, 'nodes-table-failed')).toBe(before);
    expect(before!.textContent).toMatch(/Could not load this page/);
    expect(before!.querySelector('button')?.textContent).toMatch(/Retry/);

    await click(before!.querySelector('button'));
    expect(region(m, 'nodes-table-failed')).toBe(before);
    expect(before!.textContent?.trim()).toBe('');
    expect(announcedAlertText(m.target)).toBeNull();
    expect(m.target.textContent).toContain('Node 1');
  });

  it('regex mode: the invalid-pattern region is mounted empty, says it once during a refusal, and is the same element after a fix', async () => {
    replies['page?offset=0'] = [{ rows: [node(0)], hasMore: false }];
    replies['page?offset=0&q=SECRET%28&mode=regex'] = [{ invalid: true }];
    replies['page?offset=0&q=SECRET&mode=regex'] = [{ rows: [node(9)], hasMore: false }];
    const m = await mount();

    const before = region(m, 'nodes-regex-invalid');
    expect(before, 'the region exists before any refusal').toBeTruthy();
    expect(before!.getAttribute('role')).toBe('alert');
    expect(before!.textContent?.trim()).toBe('');

    const box = region(m, 'nodes-search') as HTMLInputElement;
    const check = region(m, 'nodes-regex') as HTMLInputElement;
    check.checked = true; check.dispatchEvent(new Event('change', { bubbles: true })); await settle();
    const type = async (v: string) => { box.value = v; box.dispatchEvent(new Event('input', { bubbles: true })); box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await settle(); };

    await type('SECRET(');
    expect(region(m, 'nodes-regex-invalid')).toBe(before);
    expect(before!.textContent).toMatch(/not a valid pattern/i);
    expect(before!.textContent).not.toContain('SECRET');
    expect(box.getAttribute('aria-describedby')?.split(' ')).toContain(before!.id);

    await type('SECRET');
    expect(region(m, 'nodes-regex-invalid')).toBe(before);
    expect(before!.textContent?.trim()).toBe('');
    expect(box.getAttribute('aria-describedby') ?? '').not.toContain(before!.id);
    expect(m.target.textContent).toContain('Node 9');
  });

  it('regex read failure: Retry clears the persistent alert and renders the returned row', async () => {
    replies['page?offset=0'] = [{ rows: [node(0)], hasMore: false }];
    replies['page?offset=0&q=needle&mode=regex'] = [FAIL, { rows: [node(8, { name: 'Regex result' })], hasMore: false }];
    const m = await mount();
    const check = region(m, 'nodes-regex') as HTMLInputElement;
    check.checked = true; check.dispatchEvent(new Event('change', { bubbles: true })); await settle();
    const box = region(m, 'nodes-search') as HTMLInputElement;
    box.value = 'needle'; box.dispatchEvent(new Event('input', { bubbles: true }));
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await settle();
    const alert = region(m, 'nodes-table-failed')!;
    expect(alert.textContent).toMatch(/Could not load this page/);
    await click(alert.querySelector('button'));
    expect(region(m, 'nodes-table-failed')).toBe(alert);
    expect(alert.textContent?.trim()).toBe('');
    expect(m.target.textContent).toContain('Regex result');
  });

  it('tree mode: the failed-folder alert is mounted empty, names a failed read during it, and is the same element after Retry', async () => {
    window.localStorage.setItem('hadron:memoryBrowser:nodesPane', 'tree');
    const seg = (cursor: string | null, rows: Array<Record<string, unknown>>) => ({ rows, hasMore: cursor !== null, endCursor: cursor, nodeConsumed: rows.length });
    replies['children?parent=&nodeOffset=0'] = [seg(null, [node(1), node(0)])];
    replies['children?parent=a%3An0001&nodeOffset=0'] = [FAIL, seg(null, [node(7, { loc: 'a:n0001:k', name: 'Kid' })])];
    const m = await mount();

    const before = region(m, 'tree-failed');
    expect(before, 'the region exists before any failure').toBeTruthy();
    expect(before!.getAttribute('role')).toBe('alert');
    expect(before!.textContent?.trim()).toBe('');
    expect(announcedAlertText(m.target)).toBeNull();

    await click(folderRow(m, 'a:n0001')?.querySelector('button[aria-label="Expand"]'));
    expect(region(m, 'tree-failed')).toBe(before);
    expect(before!.textContent).toBe('Could not load folder a:n0001.');
    // the row's own text is visible content, not a second live region
    const rowText = [...m.target.querySelectorAll('[data-testid="tree-list"] span')].find((s) => /Could not load/.test(s.textContent ?? ''));
    expect(rowText?.getAttribute('role')).toBeNull();

    const failedRow = folderRow(m, 'a:n0001')?.nextElementSibling;
    const retry = failedRow?.querySelector('button');
    expect(retry?.textContent).toMatch(/Retry/);
    await click(retry);
    expect(region(m, 'tree-failed')).toBe(before);
    expect(before!.textContent?.trim()).toBe('');
    expect(m.target.textContent).toContain('Kid');
  });

  it('announces a failed top-level tree read with the generic message', async () => {
    window.localStorage.setItem('hadron:memoryBrowser:nodesPane', 'tree');
    let resolveRead!: (response: Response) => void;
    const fetchRoot = vi.fn()
      .mockImplementationOnce(() => new Promise<Response>((resolve) => { resolveRead = resolve; }))
      .mockResolvedValueOnce(json({ rows: [node(4)], hasMore: false, endCursor: null, nodeConsumed: 1 }));
    vi.stubGlobal('fetch', fetchRoot);
    const m = await mount();
    const alert = region(m, 'tree-failed')!;
    expect(fetchRoot).toHaveBeenCalledTimes(1);
    expect(String(fetchRoot.mock.calls[0][0])).toBe('/app/memories/mem-1/nodes/children?parent=&nodeOffset=0');
    expect(alert.getAttribute('role')).toBe('alert');
    expect(alert.textContent?.trim()).toBe('');
    resolveRead(json(FAIL));
    await settle();
    expect(region(m, 'tree-failed')).toBe(alert);
    expect(alert.textContent?.trim()).toBe('Could not load this page.');
    const retry = [...m.target.querySelectorAll('[data-testid="tree-list"] button')].find((b) => /Retry/.test(b.textContent ?? ''));
    await click(retry);
    expect(fetchRoot).toHaveBeenCalledTimes(2);
    expect(String(fetchRoot.mock.calls[1][0])).toBe('/app/memories/mem-1/nodes/children?parent=&nodeOffset=0');
    expect(region(m, 'tree-failed')).toBe(alert);
    expect(alert.textContent?.trim()).toBe('');
    expect(m.target.textContent).toContain('Node 4');
  });

  it('names each failed folder and re-announces a failed retry in the same region', async () => {
    window.localStorage.setItem('hadron:memoryBrowser:nodesPane', 'tree');
    const seg = (rows: Array<Record<string, unknown>>) => ({ rows, hasMore: false, endCursor: null, nodeConsumed: rows.length });
    replies['children?parent=&nodeOffset=0'] = [seg([node(0), node(1)])];
    replies['children?parent=a%3An0000&nodeOffset=0'] = [FAIL, FAIL];
    replies['children?parent=a%3An0001&nodeOffset=0'] = [FAIL];
    const m = await mount();
    const alert = region(m, 'tree-failed')!;
    await click(folderRow(m, 'a:n0000')?.querySelector('button[aria-label="Expand"]'));
    await click(folderRow(m, 'a:n0001')?.querySelector('button[aria-label="Expand"]'));
    expect([...alert.querySelectorAll('span')].map((s) => s.textContent?.trim())).toEqual([
      'Could not load folder a:n0000.', 'Could not load folder a:n0001.',
    ]);
    await click(folderRow(m, 'a:n0001')?.querySelector('button[aria-label="Collapse"]'));
    expect(alert.textContent).toContain('a:n0000');
    expect(alert.textContent).not.toContain('a:n0001');
    // The failed status row immediately follows the expanded folder row.
    const retry = folderRow(m, 'a:n0000')?.nextElementSibling?.querySelector('button');
    expect(retry?.textContent).toMatch(/Retry/);
    retry!.click();
    flushSync();
    expect(region(m, 'tree-failed')).toBe(alert);
    expect(alert.textContent?.trim()).toBe('');
    await settle();
    expect(region(m, 'tree-failed')).toBe(alert);
    expect(alert.textContent).toContain('Could not load folder a:n0000.');
  });

});
