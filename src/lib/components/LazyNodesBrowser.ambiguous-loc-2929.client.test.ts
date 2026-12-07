import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, wait, type Mounted } from '$lib/test/mountComponent';
import LazyNodesBrowser from './LazyNodesBrowser.svelte';

const OWN = 'mem-1', BASE = 'mem-base';
const segment = (memoryId: string, loc = 'a') => ({ id: `segment:${memoryId}:${loc}`, loc, name: loc, description: null, nodeType: '', tags: [], memoryId, hasNode: false });
const page = (rows: unknown[]) => new Response(JSON.stringify({ rows, hasMore: false, endCursor: null, shadows: [] }));
let mounted: Mounted<Record<string, unknown>> | undefined;
let folderReply: () => Promise<Response>;
beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem('hadron:memoryBrowser:nodesPane', 'tree');
  vi.stubGlobal('fetch', (url: string) => String(url).includes('parent=') && String(url).endsWith('parent=')
    ? Promise.resolve(page([segment(OWN), segment(BASE)])) : folderReply());
});
afterEach(() => { mounted?.unmount(); mounted = undefined; vi.unstubAllGlobals(); });
async function openBoth() {
  mounted = mountComponent(LazyNodesBrowser as never, { memoryId: OWN } as never) as Mounted<Record<string, unknown>>;
  await wait(5); flushSync();
  const buttons = [...mounted.target.querySelectorAll<HTMLButtonElement>('button[aria-label="Expand"]')];
  expect(buttons).toHaveLength(2);
  buttons[0].click(); buttons[1].click();
  await wait(5); flushSync();
  return mounted.target;
}
const entries = (root: HTMLElement, id: string) => [...root.querySelectorAll(`[data-testid="${id}"] > span`)].map((s) => s.textContent);
it('distinguishes simultaneous failed folders at the same loc', async () => {
  folderReply = async () => new Response(JSON.stringify({ failed: true }));
  const root = await openBoth();
  expect(entries(root, 'tree-failed')).toEqual(['Could not load folder a.', 'Could not load inherited folder a.']);
});
it('distinguishes simultaneous pending folders at the same loc', async () => {
  folderReply = () => new Promise<Response>(() => {});
  const root = await openBoth();
  expect(entries(root, 'tree-loading')).toEqual(['Loading a…', 'Loading inherited folder a…']);
});
it('keeps the existing announcement for an unambiguous inherited folder', async () => {
  vi.stubGlobal('fetch', (url: string) => String(url).endsWith('parent=') ? Promise.resolve(page([segment(BASE)])) : Promise.resolve(new Response(JSON.stringify({ failed: true }))));
  mounted = mountComponent(LazyNodesBrowser as never, { memoryId: OWN } as never) as Mounted<Record<string, unknown>>;
  await wait(5); flushSync();
  mounted.target.querySelector<HTMLButtonElement>('button[aria-label="Expand"]')!.click();
  await wait(5); flushSync();
  expect(entries(mounted.target, 'tree-failed')).toEqual(['Could not load folder a.']);
});
