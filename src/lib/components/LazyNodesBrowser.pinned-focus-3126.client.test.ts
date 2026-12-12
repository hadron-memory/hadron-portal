import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mountComponent, type Mounted } from '$lib/test/mountComponent';
import LazyNodesBrowser from './LazyNodesBrowser.svelte';
import { segment, page, failure } from '$lib/test/fixtures/tree-browser-pages';

// portal#3126: the row holding focus stays mounted however far the tree scrolls (as TreeView.svelte does), Tab and
// Shift+Tab from it reach its neighbouring rows, and the #3079 policy is unchanged: the same button after a failure,
// the first added item after a success. jsdom has no layout, so the scroll is driven through scrollTop plus a scroll event.

const OWN = 'mem-own';
type Reply = Response | Promise<Response>;
let mounted: Mounted<Record<string, unknown>> | undefined;
let queues: Map<string, Reply[]>;
const queue = (parent: string, after: string | null, ...replies: Reply[]) => queues.set(`${parent}|${after}`, replies);
const deferred = () => {
  let resolve!: (r: Response) => void;
  const promise = new Promise<Response>((r) => (resolve = r));
  return { promise, resolve };
};
const root = () => mounted!.target;
const button = (text: string) => [...root().querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text);
const active = () => document.activeElement as HTMLElement | null;
const scroller = () => root().querySelector<HTMLElement>('[data-testid="tree-scroller"]')!;
const scrollTo = async (top: number) => {
  const el = scroller();
  el.scrollTop = top;
  el.dispatchEvent(new Event('scroll'));
  await vi.waitFor(() => expect(Number(root().querySelector<HTMLElement>('[data-testid="tree-list"] > li')?.style.height.replace('px', ''))).toBeGreaterThan(0));
  await new Promise((r) => setTimeout(r, 0));
};
const rows = (n: number, from = 0) => Array.from({ length: n }, (_, i) => segment(OWN, `r${String(from + i).padStart(3, '0')}`));
const mount = () => { mounted = mountComponent(LazyNodesBrowser as never, { memoryId: OWN } as never) as Mounted<Record<string, unknown>>; };
const tab = (el: HTMLElement, shiftKey = false) => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true }));

beforeEach(() => {
  queues = new Map();
  window.localStorage.clear();
  window.localStorage.setItem('hadron:memoryBrowser:nodesPane', 'tree');
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://localhost');
    return queues.get(`${url.searchParams.get('parent')}|${url.searchParams.get('after')}`)?.shift() ?? failure();
  }));
});
afterEach(() => { mounted?.unmount(); mounted = undefined; vi.unstubAllGlobals(); });

/** 120 rows then Load more: focus Load more at the bottom, then scroll to the top so it is far outside the window. */
async function loadMoreScrolledAway(read: Reply) {
  queue('', null, page(rows(120), 'c1'));
  queue('', 'c1', read);
  mount();
  await vi.waitFor(() => expect(root().querySelector('[data-testid="tree-list"] > li')).not.toBeNull());
  await scrollTo(120 * 32);
  await vi.waitFor(() => expect(button('Load more nodes')).toBeDefined());
  const control = button('Load more nodes')!;
  control.focus();
  expect(active()).toBe(control);
  await scrollTo(0);
  return control;
}

it('Load more: scrolled out of the window while it reads, the same button is still mounted and focused', async () => {
  const d = deferred();
  const control = await loadMoreScrolledAway(d.promise);
  control.click();
  await vi.waitFor(() => expect(control.getAttribute('aria-disabled')).toBe('true'));
  await scrollTo(0);
  expect(control.isConnected).toBe(true);
  expect(active()).toBe(control);
  d.resolve(page(rows(1, 120)));
});

it('Load more: a failure after scrolling away leaves the same button focused', async () => {
  const control = await loadMoreScrolledAway(failure());
  control.click();
  await vi.waitFor(() => expect(control.getAttribute('aria-disabled')).not.toBe('true'));
  await new Promise((r) => setTimeout(r, 0));
  expect(control.isConnected).toBe(true);
  expect(active()).toBe(control);
});

it('Load more: a success after scrolling away focuses the first item the read added', async () => {
  const d = deferred();
  const control = await loadMoreScrolledAway(d.promise);
  control.click();
  await vi.waitFor(() => expect(control.getAttribute('aria-disabled')).toBe('true'));
  d.resolve(page(rows(2, 120)));
  await vi.waitFor(() => expect(active()?.closest('li')?.textContent).toContain('r120'));
});

it('Shift+Tab from the pinned Load more reaches the row above it, Tab from it leaves the tree to the browser', async () => {
  const control = await loadMoreScrolledAway(page([]));
  const shift = tab(control, true);
  expect(shift).toBe(false); // preventDefault: we moved focus ourselves
  await vi.waitFor(() => expect(active()?.closest('li')?.textContent).toContain('r119'));
  const prev = active()!;
  expect(prev.getAttribute('aria-label')).toBe('Expand');
});

it('Retry: scrolled out of the window it stays mounted and focused, and Tab from it reaches the next row', async () => {
  queue('', null, page([segment(OWN, 'f'), ...rows(120)]));
  queue('f', null, failure());
  mount();
  await vi.waitFor(() => expect(root().querySelector('button[aria-label="Expand"]')).not.toBeNull());
  root().querySelector<HTMLButtonElement>('button[aria-label="Expand"]')!.click();
  await vi.waitFor(() => expect(button('Retry')).toBeDefined());
  const control = button('Retry')!;
  control.focus();
  await scrollTo(100 * 32);
  expect(control.isConnected).toBe(true);
  expect(active()).toBe(control);
  expect(tab(control)).toBe(false);
  await vi.waitFor(() => expect(active()?.closest('li')?.textContent).toContain('r000'));
});

it('the window losing focus does not release the pin: the row is still mounted when it scrolls away', async () => {
  queue('', null, page(rows(120), 'c1'));
  mount();
  await vi.waitFor(() => expect(root().querySelector('[data-testid="tree-list"] > li')).not.toBeNull());
  await scrollTo(120 * 32);
  await vi.waitFor(() => expect(button('Load more nodes')).toBeDefined());
  const control = button('Load more nodes')!;
  control.focus();
  // A tab switch fires focusout with no relatedTarget while document.activeElement stays on the button.
  control.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
  await new Promise((r) => setTimeout(r, 0));
  await scrollTo(0);
  expect(control.isConnected).toBe(true);
  expect(active()).toBe(control);
});

it('focus moving out of the tree releases the pin: a row scrolled away afterwards is unmounted again', async () => {
  queue('', null, page(rows(120), 'c1'));
  mount();
  await vi.waitFor(() => expect(root().querySelector('[data-testid="tree-list"] > li')).not.toBeNull());
  await scrollTo(120 * 32);
  await vi.waitFor(() => expect(button('Load more nodes')).toBeDefined());
  const control = button('Load more nodes')!;
  control.focus();
  const outside = document.createElement('button');
  document.body.append(outside);
  outside.focus();
  await new Promise((r) => setTimeout(r, 0));
  await scrollTo(0);
  expect(control.isConnected).toBe(false);
  outside.remove();
});
