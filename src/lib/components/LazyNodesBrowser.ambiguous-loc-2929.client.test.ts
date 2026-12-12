import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mountComponent, type Mounted } from '$lib/test/mountComponent';
import LazyNodesBrowser from './LazyNodesBrowser.svelte';
import { segment as treeSegment, page, failure } from '$lib/test/fixtures/tree-browser-pages';

const OWN = 'mem-1', BASE = 'mem-base', OTHER = 'mem-other';
const segment = (memoryId: string, loc = 'a') => treeSegment(memoryId, loc);
let mounted: Mounted<Record<string, unknown>> | undefined;
let topRows: unknown[];
let topReply: (() => Promise<Response>) | undefined;
let folderReply: () => Promise<Response>;
let requests: string[];
let unexpected: string[];
const expanders = () => [...mounted!.target.querySelectorAll<HTMLButtonElement>('button[aria-label="Expand"]')];
const entries = (id: string) => [...mounted!.target.querySelectorAll(`[data-testid="${id}"] > span`)].map((s) => s.textContent);
async function open(count: number) {
  mounted = mountComponent(LazyNodesBrowser as never, { memoryId: OWN } as never) as Mounted<Record<string, unknown>>;
  await vi.waitFor(() => expect(expanders()).toHaveLength(count));
}
async function openAll(count: number) {
  await open(count);
  for (const button of expanders()) button.click();
}
beforeEach(() => {
  requests = []; unexpected = [];
  topRows = [segment(OWN), segment(BASE)];
  topReply = undefined;
  folderReply = async () => failure();
  window.localStorage.clear();
  window.localStorage.setItem('hadron:memoryBrowser:nodesPane', 'tree');
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://localhost');
    requests.push(url.href);
    if (url.pathname === `/app/memories/${OWN}/nodes/memory-name` && [BASE, OTHER].includes(url.searchParams.get('ref') ?? '') && [...url.searchParams.keys()].length === 1) return Promise.resolve(new Response(JSON.stringify({ name: null })));
    const validPage = url.pathname === `/app/memories/${OWN}/nodes/children` && ['', 'a'].includes(url.searchParams.get('parent') ?? '<missing>') && [...url.searchParams.keys()].every((key) => key === 'parent');
    if (!validPage) { unexpected.push(url.href); return Promise.resolve(failure()); }
    return url.searchParams.get('parent') === '' ? (topReply?.() ?? Promise.resolve(page(topRows))) : folderReply();
  });
});
afterEach(() => { mounted?.unmount(); mounted = undefined; vi.unstubAllGlobals(); expect(unexpected).toEqual([]); expect(requests.some((s) => new URL(s).pathname.endsWith('/nodes/children'))).toBe(true); });

it('distinguishes simultaneous failed folders at the same loc', async () => {
  await openAll(2);
  await vi.waitFor(() => expect(entries('tree-failed')).toEqual(['Could not load folder a.', 'Could not load inherited folder a.']));
});
it('distinguishes simultaneous pending folders at the same loc', async () => {
  folderReply = () => new Promise<Response>(() => {});
  await openAll(2);
  await vi.waitFor(() => expect(entries('tree-loading')).toEqual(['Loading a…', 'Loading inherited folder a…']));
});
it('keeps the existing announcement when an own row has a different loc', async () => {
  topRows = [segment(OWN, 'other'), segment(BASE)];
  await open(2);
  expanders()[1].click();
  await vi.waitFor(() => expect(entries('tree-failed')).toEqual(['Could not load folder a.']));
});
it('clears only the retried folder announcement after a successful retry', async () => {
  let calls = 0;
  folderReply = async () => ++calls <= 2 ? failure() : page([segment(OWN, 'a:child')]);
  await openAll(2);
  await vi.waitFor(() => expect(entries('tree-failed')).toHaveLength(2));
  const retry = mounted!.target.querySelector<HTMLButtonElement>('button[aria-label="Retry folder a"]');
  expect(retry).not.toBeNull();
  retry!.click();
  await vi.waitFor(() => expect(entries('tree-failed')).toEqual(['Could not load inherited folder a.']));
});
it('keeps the existing inherited wording for two inherited memories at one loc', async () => {
  topRows = [segment(BASE), segment(OTHER)];
  await openAll(2);
  await vi.waitFor(() => expect(entries('tree-failed')).toEqual(['Could not load inherited folder a.', 'Could not load inherited folder a.']));
});
it('keeps the existing inherited loading wording for two inherited memories at one loc', async () => {
  topRows = [segment(BASE), segment(OTHER)];
  folderReply = () => new Promise<Response>(() => {});
  await openAll(2);
  await vi.waitFor(() => expect(entries('tree-loading')).toEqual(['Loading inherited folder a…', 'Loading inherited folder a…']));
});
it('retries the top-level read under the same top key', async () => {
  let calls = 0;
  topReply = async () => ++calls === 1 ? failure() : page([segment(OWN)]);
  mounted = mountComponent(LazyNodesBrowser as never, { memoryId: OWN } as never) as Mounted<Record<string, unknown>>;
  await vi.waitFor(() => expect(entries('tree-failed')).toEqual(['Could not load this page.']));
  const retry = [...mounted.target.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Retry')!;
  retry.click();
  await vi.waitFor(() => expect(expanders()).toHaveLength(1));
  expect(entries('tree-failed')).toEqual([]);
  expect(calls).toBe(2);
});
