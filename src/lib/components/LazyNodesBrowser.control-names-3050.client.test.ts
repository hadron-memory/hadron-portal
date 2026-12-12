import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mountComponent, type Mounted } from '$lib/test/mountComponent';
import LazyNodesBrowser from './LazyNodesBrowser.svelte';
import { segment as treeSegment, page, failure } from '$lib/test/fixtures/tree-browser-pages';
import { dictionary, clearDictionary } from '$lib/test/i18n-dictionary';

vi.mock('$lib/i18n/t', async (importOriginal) =>
  (await import('$lib/test/i18n-dictionary')).withDictionary(await importOriginal()));

const OWN = 'mem-own', BASE = 'mem-base';
const segment = (memoryId: string, loc = 'shared') => treeSegment(memoryId, loc);
let mounted: Mounted<Record<string, unknown>> | undefined;
let replies: Response[];
let requests: string[];
let unexpected: string[];
let injectWrongPath: boolean;
let injectWrongParam: boolean;
let expectedUnexpected: string[];
let route: (url: URL) => Response | Promise<Response>;
const controls = (text: string) => [...mounted!.target.querySelectorAll<HTMLButtonElement>('button')].filter((b) => b.textContent?.trim() === text);
const includesVisibleLabel = (button: HTMLButtonElement) => expect(button.getAttribute('aria-label')).toContain(button.textContent!.trim());
const expand = () => [...mounted!.target.querySelectorAll<HTMLButtonElement>('button[aria-label="Expand"]')];
async function open() {
  mounted = mountComponent(LazyNodesBrowser as never, { memoryId: OWN } as never) as Mounted<Record<string, unknown>>;
  await vi.waitFor(() => expect(expand()).toHaveLength(2));
  expand()[0].click();
  await vi.waitFor(() => expect(mounted!.target.querySelectorAll('button[aria-expanded="true"]')).toHaveLength(1));
  const parents = [...mounted!.target.querySelectorAll<HTMLElement>('[data-testid="tree-list"] > li')].filter((row) => row.querySelector('[data-testid="tree-branch"]')?.textContent?.trim() === 'shared');
  expect(parents).toHaveLength(2);
  const inheritedExpander = parents[1].querySelector<HTMLButtonElement>('button[aria-label="Expand"]');
  expect(inheritedExpander).not.toBeNull();
  inheritedExpander!.click();
}
beforeEach(() => {
  replies = []; requests = []; unexpected = []; expectedUnexpected = []; injectWrongPath = false; injectWrongParam = false;
  route = (url) => url.searchParams.get('parent') === '' ? page([segment(OWN), segment(BASE)]) : replies.shift() ?? failure();
  window.localStorage.clear();
  window.localStorage.setItem('hadron:memoryBrowser:nodesPane', 'tree');
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://localhost');
    if (injectWrongPath) url.pathname = '/wrong-path';
    if (injectWrongParam) url.searchParams.set('wrong', '1');
    requests.push(url.href);
    if (url.pathname === `/app/memories/${OWN}/nodes/memory-name` && url.searchParams.get('ref') === BASE && [...url.searchParams.keys()].length === 1) return new Response(JSON.stringify({ name: null }));
    const parent = url.searchParams.get('parent');
    const after = url.searchParams.get('after');
    const validPage = url.pathname === `/app/memories/${OWN}/nodes/children` && (parent === '' || parent === 'shared') && (after === null || (parent === '' ? after === 'top-next' : ['own-cursor', 'base-cursor'].includes(after))) && [...url.searchParams.keys()].every((key) => key === 'parent' || key === 'after');
    if (!validPage) {
      unexpected.push(url.pathname);
      return failure();
    }
    return route(url);
  }));
});
afterEach(() => { mounted?.unmount(); mounted = undefined; vi.unstubAllGlobals(); clearDictionary(); expect(unexpected).toEqual(expectedUnexpected); });

it('names both same-loc Retry controls and each retries its own folder', async () => {
  replies.push(failure(), failure(), page([segment(BASE, 'shared:base')]), page([segment(OWN, 'shared:own')]));
  await open();
  await vi.waitFor(() => expect(controls('Retry')).toHaveLength(2));
  const [own, inherited] = controls('Retry');
  [own, inherited].forEach(includesVisibleLabel);
  expect(own.getAttribute('aria-label')).toBe('Retry folder shared');
  expect(inherited.getAttribute('aria-label')).toBe('Retry inherited folder shared');
  inherited.click();
  await vi.waitFor(() => expect(controls('Retry')).toHaveLength(1));
  expect(controls('Retry')[0].getAttribute('aria-label')).toBe('Retry folder shared');
  const treeRows = [...mounted!.target.querySelectorAll<HTMLElement>('[data-testid="tree-list"] > li')];
  const ownRetryRow = controls('Retry')[0].closest('li');
  expect(ownRetryRow).not.toBeNull();
  const baseChildRow = [...mounted!.target.querySelectorAll<HTMLElement>('[data-testid="tree-branch"]')]
    .find((el) => el.textContent?.trim() === 'shared:base');
  expect(baseChildRow, 'inherited retry must insert the base child row').toBeDefined();
  expect(mounted!.target.textContent).not.toContain('shared:own');
  const baseChildListRow = baseChildRow?.closest('li');
  expect(baseChildListRow).not.toBeNull();
  const parentRows = treeRows.filter((row) => row.querySelector('[data-testid="tree-branch"]')?.textContent?.trim() === 'shared');
  expect(parentRows).toHaveLength(2);
  const inheritedParentRow = parentRows[1];
  expect(treeRows.indexOf(ownRetryRow!)).toBeLessThan(treeRows.indexOf(inheritedParentRow));
  expect(treeRows.indexOf(baseChildListRow!)).toBe(treeRows.indexOf(inheritedParentRow) + 1);
  own.click();
  await vi.waitFor(() => expect(controls('Retry')).toHaveLength(0));
  expect(mounted!.target.textContent).toContain('shared:own');
  expect(requests.filter((s) => new URL(s).searchParams.get('parent') === 'shared')).toHaveLength(4);
});

it('names same-loc Load more controls and preserves their cursors', async () => {
  replies.push(page([segment(OWN, 'shared:own-first')], 'own-cursor'), page([segment(BASE, 'shared:base-first')], 'base-cursor'), page([segment(BASE, 'shared:base-next')]), page([segment(OWN, 'shared:own-next')]));
  await open();
  await vi.waitFor(() => expect(controls('Load more nodes')).toHaveLength(2));
  const [own, inherited] = controls('Load more nodes');
  [own, inherited].forEach(includesVisibleLabel);
  expect(own.getAttribute('aria-label')).toBe('Load more nodes in folder shared');
  expect(inherited.getAttribute('aria-label')).toBe('Load more nodes in inherited folder shared');
  inherited.click(); own.click();
  await vi.waitFor(() => expect(requests.filter((s) => s.includes('after=')).length).toBe(2));
  expect(requests.filter((s) => new URL(s).searchParams.has('after')).map((s) => new URL(s).search)).toEqual(['?parent=shared&after=base-cursor', '?parent=shared&after=own-cursor']);
  await vi.waitFor(() => { expect(mounted!.target.textContent).toContain('shared:base-next'); expect(mounted!.target.textContent).toContain('shared:own-next'); });
});

it('keeps unambiguous inherited controls useful', async () => {
  route = (url) => url.searchParams.get('parent') === '' ? page([segment(BASE)]) : failure();
  mounted = mountComponent(LazyNodesBrowser as never, { memoryId: OWN } as never) as Mounted<Record<string, unknown>>;
  await vi.waitFor(() => expect(expand()).toHaveLength(1));
  expand()[0].click();
  await vi.waitFor(() => expect(controls('Retry')).toHaveLength(1));
  expect(controls('Retry')[0].getAttribute('aria-label')).toBe('Retry inherited folder shared');
});

it('keeps top-level Retry and Load more meaningful and working', async () => {
  let calls = 0;
  route = (url) => {
    calls++;
    if (calls === 1) return failure();
    return calls === 2 ? page([segment(OWN)], 'top-next') : page([segment(OWN, 'another')]);
  };
  mounted = mountComponent(LazyNodesBrowser as never, { memoryId: OWN } as never) as Mounted<Record<string, unknown>>;
  await vi.waitFor(() => expect(controls('Retry')).toHaveLength(1));
  includesVisibleLabel(controls('Retry')[0]);
  expect(controls('Retry')[0].getAttribute('aria-label')).toBe('Retry');
  controls('Retry')[0].click();
  await vi.waitFor(() => expect(controls('Load more nodes')).toHaveLength(1));
  includesVisibleLabel(controls('Load more nodes')[0]);
  expect(controls('Load more nodes')[0].getAttribute('aria-label')).toBe('Load more nodes');
  controls('Load more nodes')[0].click();
  await vi.waitFor(() => expect(expand()).toHaveLength(2));
  expect(calls).toBe(3);
  const childRequests = requests.map((s) => new URL(s)).filter((url) => url.pathname.endsWith('/nodes/children'));
  expect(childRequests.map((url) => [url.searchParams.get('parent'), url.searchParams.get('after')])).toEqual([['', null], ['', null], ['', 'top-next']]);
});

it('reports a wrong request path outside the caught fetch', async () => {
  injectWrongPath = true; expectedUnexpected = ['/wrong-path'];
  mounted = mountComponent(LazyNodesBrowser as never, { memoryId: OWN } as never) as Mounted<Record<string, unknown>>;
  await vi.waitFor(() => expect(controls('Retry')).toHaveLength(1));
  expect(unexpected).toEqual(['/wrong-path']);
});

// Only the visible verbs are translated; the phrase falls back to English.
// This must work before every locale has supplied every contextual phrase.
it('keeps translated visible verbs in own, inherited, and top action names', async () => {
  dictionary['nodes-tab.retry'] = 'Reintentar';
  dictionary['nodes-tab.more-nodes'] = 'Cargar más';
  dictionary['nodes-tab.retry-folder-name'] = 'Carpeta {loc}: {verb}';
  dictionary['nodes-tab.retry-inherited-folder-name'] = 'Carpeta heredada {loc}'; // malformed: no verb
  dictionary['nodes-tab.more-folder-name'] = 'Carpeta {loc}: {verb}';
  dictionary['nodes-tab.more-inherited-folder-name'] = 'Carpeta heredada {loc}';
  replies.push(failure(), failure());
  await open();
  await vi.waitFor(() => expect(controls('Reintentar')).toHaveLength(2));
  controls('Reintentar').forEach(includesVisibleLabel);
  expect(controls('Reintentar').map((b) => b.getAttribute('aria-label'))).toEqual(['Carpeta shared: Reintentar', 'Reintentar Carpeta heredada shared']);
  mounted!.unmount(); mounted = undefined;
  requests = []; replies = [page([segment(OWN, 'shared:own-first')], 'own-cursor'), page([segment(BASE, 'shared:base-first')], 'base-cursor')];
  await open();
  await vi.waitFor(() => expect(controls('Cargar más')).toHaveLength(2));
  controls('Cargar más').forEach(includesVisibleLabel);
  expect(controls('Cargar más').map((b) => b.getAttribute('aria-label'))).toEqual(['Carpeta shared: Cargar más', 'Cargar más Carpeta heredada shared']);
  mounted!.unmount(); mounted = undefined;
  let calls = 0;
  route = () => ++calls === 1 ? failure() : page([segment(OWN)], 'top-next');
  mounted = mountComponent(LazyNodesBrowser as never, { memoryId: OWN } as never) as Mounted<Record<string, unknown>>;
  await vi.waitFor(() => expect(controls('Reintentar')).toHaveLength(1));
  includesVisibleLabel(controls('Reintentar')[0]);
  controls('Reintentar')[0].click();
  await vi.waitFor(() => expect(controls('Cargar más')).toHaveLength(1));
  includesVisibleLabel(controls('Cargar más')[0]);
});


it('reports the full unexpected URL when a request has a wrong parameter', async () => {
  injectWrongParam = true;
  expectedUnexpected = [`http://localhost/app/memories/${OWN}/nodes/children?parent=&wrong=1`];
  mounted = mountComponent(LazyNodesBrowser as never, { memoryId: OWN } as never) as Mounted<Record<string, unknown>>;
  await vi.waitFor(() => expect(controls('Retry')).toHaveLength(1));
  expect(unexpected).toEqual(expectedUnexpected);
});
