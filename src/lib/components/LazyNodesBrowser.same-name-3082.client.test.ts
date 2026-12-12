/**
 * portal#3082: two inherited memories the viewer can read, with the same display name and a folder at the
 * same loc, must not share one loading line, failure line or control name. They get `, {n} of {total}` in
 * tree order; nothing else does, and a memory whose name the viewer did not get is never counted.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mountComponent, type Mounted } from '$lib/test/mountComponent';
import { segment, page, failure } from '$lib/test/fixtures/tree-browser-pages';
import LazyNodesBrowser from './LazyNodesBrowser.svelte';

const OWN = 'own-memory', ONE = 'private-base-one', TWO = 'private-base-two', THREE = 'private-base-three';
let mounted: Mounted<Record<string, unknown>> | undefined;
/** `name` answers the lookup; a function lets a test hold it back or fail it. */
let lookups: Record<string, () => Promise<Response>>;
let topRows: unknown[];
let folderReply: () => Promise<Response>;
let requests: URL[];

const named = (name: string | null) => () => Promise.resolve(new Response(JSON.stringify({ name })));
function held() {
  let release!: (name: string | null) => void;
  const pending = new Promise<Response>((resolve) => {
    release = (name) => resolve(new Response(JSON.stringify({ name })));
  });
  return { reply: () => pending, release };
}
const lines = (id: string) => [...mounted!.target.querySelectorAll(`[data-testid="${id}"] > span`)].map((s) => s.textContent ?? '');
const controls = (text: string) => [...mounted!.target.querySelectorAll<HTMLButtonElement>('button')].filter((b) => b.textContent?.trim() === text);
const names = (text: string) => controls(text).map((b) => b.getAttribute('aria-label'));

async function mountAndExpand() {
  mounted = mountComponent(LazyNodesBrowser as never, { memoryId: OWN } as never) as Mounted<Record<string, unknown>>;
  await vi.waitFor(() => expect(mounted!.target.querySelectorAll('button[aria-label="Expand"]')).toHaveLength(topRows.length));
  for (const button of mounted.target.querySelectorAll<HTMLButtonElement>('button[aria-label="Expand"]')) button.click();
}

beforeEach(() => {
  lookups = { [ONE]: named('Atlas'), [TWO]: named('Atlas'), [THREE]: named('Atlas') };
  topRows = [segment(ONE, 'a'), segment(TWO, 'a')];
  folderReply = async () => failure();
  requests = [];
  window.localStorage.clear();
  window.localStorage.setItem('hadron:memoryBrowser:nodesPane', 'tree');
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://localhost');
    requests.push(url);
    if (url.pathname.endsWith('/nodes/memory-name')) return lookups[url.searchParams.get('ref') ?? '']();
    return url.searchParams.get('parent') === '' ? Promise.resolve(page(topRows)) : folderReply();
  });
});
afterEach(() => { mounted?.unmount(); mounted = undefined; vi.unstubAllGlobals(); });

it('numbers two failed folders in the alert and in their Retry names, and each Retry reads its own folder', async () => {
  await mountAndExpand();
  await vi.waitFor(() => expect(lines('tree-failed')).toEqual(['Could not load folder a from Atlas, 1 of 2.', 'Could not load folder a from Atlas, 2 of 2.']));
  expect(names('Retry')).toEqual(['Retry folder a from Atlas, 1 of 2', 'Retry folder a from Atlas, 2 of 2']);
  folderReply = async () => page([segment(TWO, 'a:second'), segment(ONE, 'a:first')]);
  controls('Retry')[1].click();
  await vi.waitFor(() => expect(mounted!.target.textContent).toContain('a:second'));
  expect(mounted!.target.textContent).not.toContain('a:first');
  // The folder that loaded is still a member: the one still failed keeps its place.
  expect(names('Retry')).toEqual(['Retry folder a from Atlas, 1 of 2']);
});

it('numbers the loading lines', async () => {
  folderReply = () => new Promise<Response>(() => {});
  await mountAndExpand();
  await vi.waitFor(() => expect(lines('tree-loading')).toEqual(['Loading folder a from Atlas, 1 of 2…', 'Loading folder a from Atlas, 2 of 2…']));
});

it('numbers the Load more names, and each keeps its own cursor', async () => {
  const replies = [page([segment(ONE, 'a:first')], 'one-cursor'), page([segment(TWO, 'a:second')], 'two-cursor')];
  folderReply = async () => replies.shift() ?? failure();
  await mountAndExpand();
  await vi.waitFor(() => expect(names('Load more nodes')).toEqual(['Load more nodes in folder a from Atlas, 1 of 2', 'Load more nodes in folder a from Atlas, 2 of 2']));
  controls('Load more nodes')[1].click();
  await vi.waitFor(() => expect(requests.filter((u) => u.searchParams.has('after')).map((u) => u.searchParams.get('after'))).toEqual(['two-cursor']));
});

it('groups names that are read the same aloud, and speaks each as its memory is called', async () => {
  lookups = { [ONE]: named(' Project  Atlas '), [TWO]: named('project atlas') };
  await mountAndExpand();
  await vi.waitFor(() => expect(names('Retry')).toEqual(['Retry folder a from Project  Atlas, 1 of 2', 'Retry folder a from project atlas, 2 of 2']));
});

it('numbers from the tree order, not the order the lookups answer', async () => {
  const [one, two, three] = [held(), held(), held()];
  lookups = { [ONE]: one.reply, [TWO]: two.reply, [THREE]: three.reply };
  topRows = [segment(ONE, 'a'), segment(TWO, 'a'), segment(THREE, 'a')];
  await mountAndExpand();
  three.release('Atlas');
  await vi.waitFor(() => expect(names('Retry')).toEqual(['Retry inherited folder a', 'Retry inherited folder a', 'Retry folder a from Atlas']));
  two.release('Atlas');
  await vi.waitFor(() => expect(names('Retry')).toEqual(['Retry inherited folder a', 'Retry folder a from Atlas, 1 of 2', 'Retry folder a from Atlas, 2 of 2']));
  one.release('Atlas');
  await vi.waitFor(() => expect(names('Retry')).toEqual(['Retry folder a from Atlas, 1 of 3', 'Retry folder a from Atlas, 2 of 3', 'Retry folder a from Atlas, 3 of 3']));
});

it('gives no ordinal to a unique name, an own folder, or the same name at another loc', async () => {
  lookups = { [ONE]: named('Atlas'), [TWO]: named('Beacon'), [THREE]: named('Atlas') };
  topRows = [segment(OWN, 'a'), segment(ONE, 'a'), segment(TWO, 'a'), segment(THREE, 'b')];
  await mountAndExpand();
  await vi.waitFor(() => expect(lines('tree-failed')).toEqual([
    'Could not load folder a.',
    'Could not load folder a from Atlas.',
    'Could not load folder a from Beacon.',
    'Could not load folder b.',
  ]));
});

it.each([
  ['unreadable', named(null)],
  ['failed', () => Promise.resolve(failure())],
])('never numbers or counts a memory whose lookup was %s', async (_case, refused) => {
  lookups = { [ONE]: refused, [TWO]: refused, [THREE]: named('Atlas') };
  topRows = [segment(ONE, 'a'), segment(TWO, 'a'), segment(THREE, 'a')];
  await mountAndExpand();
  await vi.waitFor(() => expect(lines('tree-failed')).toEqual([
    'Could not load inherited folder a.',
    'Could not load inherited folder a.',
    'Could not load folder a from Atlas.',
  ]));
  expect(names('Retry')).toEqual(['Retry inherited folder a', 'Retry inherited folder a', 'Retry folder a from Atlas']);
  expect(mounted!.target.innerHTML).not.toContain('private-base');
});

it('does not count the viewed memory\'s own folder, though its row carries a name', async () => {
  topRows = [{ ...segment(OWN, 'a'), sourceMemoryName: 'Atlas' }, segment(ONE, 'a')];
  await mountAndExpand();
  await vi.waitFor(() => expect(names('Retry')).toEqual(['Retry folder a', 'Retry folder a from Atlas']));
});
