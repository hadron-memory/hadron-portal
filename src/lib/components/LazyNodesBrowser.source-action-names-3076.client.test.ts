import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mountComponent, type Mounted } from '$lib/test/mountComponent';
import { segment, page, failure } from '$lib/test/fixtures/tree-browser-pages';
import LazyNodesBrowser from './LazyNodesBrowser.svelte';

const OWN = 'own-memory', BASE = 'private-base-one', OTHER = 'private-base-two';
let mounted: Mounted<Record<string, unknown>> | undefined;
let sourceNames: Record<string, string | null>;
let topRows: unknown[];
let folderReplies: Response[];
let requests: URL[];
let unexpected: string[];
const controls = (text: string) => [...mounted!.target.querySelectorAll<HTMLButtonElement>('button')].filter((b) => b.textContent?.trim() === text);
const names = (text: string) => controls(text).map((button) => button.getAttribute('aria-label'));
async function mountAndExpand(count: number) {
  mounted = mountComponent(LazyNodesBrowser as never, { memoryId: OWN } as never) as Mounted<Record<string, unknown>>;
  await vi.waitFor(() => expect(mounted!.target.querySelectorAll('button[aria-label="Expand"]')).toHaveLength(count));
  for (const button of mounted.target.querySelectorAll<HTMLButtonElement>('button[aria-label="Expand"]')) button.click();
}
beforeEach(() => {
  sourceNames = { [BASE]: 'Atlas', [OTHER]: 'Beacon' };
  topRows = [segment(BASE, 'shared'), segment(OTHER, 'shared')];
  folderReplies = []; requests = []; unexpected = [];
  window.localStorage.clear();
  window.localStorage.setItem('hadron:memoryBrowser:nodesPane', 'tree');
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://localhost'); requests.push(url);
    if (url.pathname === `/app/memories/${OWN}/nodes/memory-name`) {
      const ref = url.searchParams.get('ref') ?? '';
      if (!(ref in sourceNames)) { unexpected.push(url.href); return failure(); }
      return new Response(JSON.stringify({ name: sourceNames[ref] }));
    }
    if (url.pathname !== `/app/memories/${OWN}/nodes/children` || !['', 'shared', 'solo'].includes(url.searchParams.get('parent') ?? '<missing>')) {
      unexpected.push(url.href); return failure();
    }
    return url.searchParams.get('parent') === '' ? page(topRows) : folderReplies.shift() ?? failure();
  });
});
afterEach(() => { mounted?.unmount(); mounted = undefined; vi.unstubAllGlobals(); expect(unexpected).toEqual([]); });

it('distinguishes Retry for two readable inherited sources and retries their own folders', async () => {
  folderReplies.push(failure(), failure(), page([segment(OTHER, 'shared:other')]), page([segment(BASE, 'shared:base')]));
  await mountAndExpand(2);
  await vi.waitFor(() => expect(names('Retry')).toEqual(['Retry folder shared from Atlas', 'Retry folder shared from Beacon']));
  const [base, other] = controls('Retry');
  for (const button of [base, other]) expect(button.getAttribute('aria-label')).toContain(button.textContent!.trim());
  other.click();
  await vi.waitFor(() => expect(mounted!.target.textContent).toContain('shared:other'));
  expect(names('Retry')).toEqual(['Retry folder shared from Atlas']);
  expect(mounted!.target.textContent).not.toContain('shared:base');
  base.click();
  await vi.waitFor(() => expect(mounted!.target.textContent).toContain('shared:base'));
  expect(names('Retry')).toEqual([]);
  expect(requests.filter((u) => u.searchParams.get('parent') === 'shared')).toHaveLength(4);
});

it('distinguishes Load more for two readable sources and preserves each cursor', async () => {
  folderReplies.push(page([segment(BASE, 'shared:base-first')], 'base-cursor'), page([segment(OTHER, 'shared:other-first')], 'other-cursor'), page([segment(OTHER, 'shared:other-next')]), page([segment(BASE, 'shared:base-next')]));
  await mountAndExpand(2);
  await vi.waitFor(() => expect(names('Load more nodes')).toEqual(['Load more nodes in folder shared from Atlas', 'Load more nodes in folder shared from Beacon']));
  const [base, other] = controls('Load more nodes');
  for (const button of [base, other]) expect(button.getAttribute('aria-label')).toContain(button.textContent!.trim());
  other.click(); base.click();
  await vi.waitFor(() => { expect(mounted!.target.textContent).toContain('shared:other-next'); expect(mounted!.target.textContent).toContain('shared:base-next'); });
  expect(requests.filter((u) => u.searchParams.has('after')).map((u) => u.searchParams.get('after'))).toEqual(['other-cursor', 'base-cursor']);
});

it('keeps own, unreadable and unambiguous labels generic without exposing IDs', async () => {
  sourceNames[BASE] = null;
  topRows = [segment(OWN, 'shared'), segment(BASE, 'shared'), segment(OTHER, 'solo')];
  folderReplies.push(failure(), failure(), failure());
  await mountAndExpand(3);
  await vi.waitFor(() => expect(names('Retry')).toEqual(['Retry folder shared', 'Retry inherited folder shared', 'Retry inherited folder solo']));
  const baseButton = controls('Retry')[1];
  expect(baseButton.getAttribute('aria-label')).not.toContain(BASE);
  expect(mounted!.target.innerHTML).not.toContain(BASE);
  expect(mounted!.target.innerHTML).not.toContain('Atlas');
});
