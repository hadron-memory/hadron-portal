import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mountComponent, type Mounted } from '$lib/test/mountComponent';
import LazyNodesBrowser from './LazyNodesBrowser.svelte';
import { segment, page, failure } from '$lib/test/fixtures/tree-browser-pages';

// portal#3079: the tree's Retry and Load more keep focus (the policy shared with portal#3074). Four cases, each driven
// through a deferred read: while it runs the SAME button stays mounted and focused with aria-disabled and a second
// activation reads nothing; on failure it is still there; on success focus goes to the first item the read added,
// else to a tabindex="-1" status region.

const OWN = 'mem-own';
type Reply = Response | Promise<Response>;
let mounted: Mounted<Record<string, unknown>> | undefined;
let queues: Map<string, Reply[]>;
let reads: string[];
const queue = (parent: string, after: string | null, ...replies: Reply[]) => queues.set(`${parent}|${after}`, replies);
const deferred = () => {
  let resolve!: (r: Response) => void;
  const promise = new Promise<Response>((r) => (resolve = r));
  return { promise, resolve };
};
const button = (text: string) => [...mounted!.target.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text);
const active = () => document.activeElement as HTMLElement | null;
const itemRow = (name: string) => [...mounted!.target.querySelectorAll<HTMLElement>('[data-testid="tree-list"] > li')].find((li) => li.querySelector('[data-testid="tree-branch"]')?.textContent?.trim() === name);

beforeEach(() => {
  queues = new Map(); reads = [];
  window.localStorage.clear();
  window.localStorage.setItem('hadron:memoryBrowser:nodesPane', 'tree');
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://localhost');
    const key = `${url.searchParams.get('parent')}|${url.searchParams.get('after')}`;
    reads.push(key);
    return queues.get(key)?.shift() ?? failure();
  }));
});
afterEach(() => { mounted?.unmount(); mounted = undefined; vi.unstubAllGlobals(); });

const mount = () => { mounted = mountComponent(LazyNodesBrowser as never, { memoryId: OWN } as never) as Mounted<Record<string, unknown>>; };
const row = (loc: string) => segment(OWN, loc);

const cases = [
  { name: 'top-level Retry', action: 'Retry', parent: '', after: null as string | null,
    arrange: (read: Reply) => { queue('', null, failure(), read); mount(); } },
  { name: 'top-level Load more', action: 'Load more nodes', parent: '', after: 'c1',
    arrange: (read: Reply) => { queue('', null, page([row('t1')], 'c1')); queue('', 'c1', read); mount(); } },
  { name: 'nested Retry', action: 'Retry', parent: 'f', after: null as string | null,
    arrange: (read: Reply) => { queue('', null, page([row('f')])); queue('f', null, failure(), read); mount(); } },
  { name: 'nested Load more', action: 'Load more nodes', parent: 'f', after: 'c2',
    arrange: (read: Reply) => { queue('', null, page([row('f')])); queue('f', null, page([row('f:1')], 'c2')); queue('f', 'c2', read); mount(); } },
];

async function reach(c: (typeof cases)[number], read: Reply) {
  c.arrange(read);
  if (c.parent === 'f') {
    await vi.waitFor(() => expect(mounted!.target.querySelector('button[aria-label="Expand"]')).not.toBeNull());
    mounted!.target.querySelector<HTMLButtonElement>('button[aria-label="Expand"]')!.click();
  }
  await vi.waitFor(() => expect(button(c.action)).toBeDefined());
  const control = button(c.action)!;
  control.focus();
  expect(active()).toBe(control);
  return control;
}

for (const c of cases) {
  it(`${c.name}: the button stays mounted, focused and aria-disabled while it reads, and a second activation reads nothing`, async () => {
    const d = deferred();
    const control = await reach(c, d.promise);
    const before = reads.length;
    control.click();
    await vi.waitFor(() => expect(control.getAttribute('aria-disabled')).toBe('true'));
    expect(control.isConnected).toBe(true);
    expect(control.hasAttribute('disabled')).toBe(false);
    expect(active()).toBe(control);
    control.click();
    control.click();
    expect(reads.length).toBe(before + 1);
    d.resolve(page([]));
  });

  it(`${c.name}: a failed read leaves the same button present and focused`, async () => {
    const d = deferred();
    const control = await reach(c, d.promise);
    control.click();
    await vi.waitFor(() => expect(control.getAttribute('aria-disabled')).toBe('true'));
    d.resolve(failure());
    await vi.waitFor(() => expect(control.hasAttribute('aria-disabled')).toBe(false));
    expect(control.isConnected).toBe(true);
    expect(active()).toBe(control);
  });

  it(`${c.name}: a read that adds items moves focus to the first item it added`, async () => {
    const d = deferred();
    const control = await reach(c, d.promise);
    control.click();
    await vi.waitFor(() => expect(control.getAttribute('aria-disabled')).toBe('true'));
    d.resolve(page([row(`${c.parent}:n1`), row(`${c.parent}:n2`)]));
    await vi.waitFor(() => expect(control.isConnected).toBe(false));
    await vi.waitFor(() => expect(active()?.getAttribute('aria-label')).toBe('Expand'));
    expect(active()!.closest('li')).toBe(itemRow(`${c.parent}:n1`));
  });

  it(`${c.name}: a read that adds nothing moves focus to a tabindex -1 status region`, async () => {
    const d = deferred();
    const control = await reach(c, d.promise);
    control.click();
    await vi.waitFor(() => expect(control.getAttribute('aria-disabled')).toBe('true'));
    d.resolve(page([]));
    await vi.waitFor(() => expect(control.isConnected).toBe(false));
    await vi.waitFor(() => expect(active()).not.toBe(document.body));
    // The folder's own empty row (it says so itself) when the folder has no rows, else the tree's status line.
    if (c.name.includes('Retry')) {
      expect(active()!.closest('li')).not.toBeNull();
      expect(active()!.textContent!.trim()).not.toBe('');
    } else {
      expect(active()).toBe(mounted!.target.querySelector('[data-testid="tree-note"]'));
      expect(active()!.textContent).toBe('No nodes were added.');
    }
    expect(active()!.getAttribute('tabindex')).toBe('-1');
  });

  it(`${c.name}: a failed read can be activated again and reads the same page`, async () => {
    const d = deferred();
    const control = await reach(c, d.promise);
    control.click();
    await vi.waitFor(() => expect(control.getAttribute('aria-disabled')).toBe('true'));
    d.resolve(failure());
    await vi.waitFor(() => expect(control.hasAttribute('aria-disabled')).toBe(false));
    const failedKey = reads[reads.length - 1];
    queue(c.parent, c.after, page([]));
    const before = reads.length;
    control.click();
    // The second activation must make a NEW read, and of the same page.
    await vi.waitFor(() => expect(reads.length).toBe(before + 1));
    expect(reads[before]).toBe(failedKey);
  });
}

it('Load more that is followed by another page still moves focus to the first item it added', async () => {
  const d = deferred();
  queue('', null, page([row('t1')], 'c1'));
  queue('', 'c1', d.promise);
  mount();
  await vi.waitFor(() => expect(button('Load more nodes')).toBeDefined());
  const control = button('Load more nodes')!;
  control.focus();
  control.click();
  await vi.waitFor(() => expect(control.getAttribute('aria-disabled')).toBe('true'));
  d.resolve(page([row('t2'), row('t3')], 'c2'));
  await vi.waitFor(() => expect(control.isConnected).toBe(false));
  await vi.waitFor(() => expect(active()?.getAttribute('aria-label')).toBe('Expand'));
  expect(active()!.closest('li')).toBe(itemRow('t2'));
  expect(button('Load more nodes')).toBeDefined();
});

it('a reader who moved focus elsewhere while it read is neither refocused nor scrolled', async () => {
  const d = deferred();
  queue('', null, page(Array.from({ length: 40 }, (_, i) => row(`t${i}`)), 'c1'));
  queue('', 'c1', d.promise);
  mount();
  await vi.waitFor(() => expect(mounted!.target.querySelector('[data-testid="tree-scroller"]')).not.toBeNull());
  const scroller = mounted!.target.querySelector<HTMLElement>('[data-testid="tree-scroller"]')!;
  scroller.scrollTop = 40 * 32;
  scroller.dispatchEvent(new Event('scroll'));
  await vi.waitFor(() => expect(button('Load more nodes')).toBeDefined());
  const control = button('Load more nodes')!;
  control.focus();
  control.click();
  await vi.waitFor(() => expect(control.getAttribute('aria-disabled')).toBe('true'));
  // The reader goes elsewhere: focus moves to another control and the tree is scrolled back to the top.
  const elsewhere = mounted!.target.querySelector<HTMLButtonElement>('button[aria-label="Expand"]')!;
  elsewhere.focus();
  scroller.scrollTop = 0;
  scroller.dispatchEvent(new Event('scroll'));
  d.resolve(page(Array.from({ length: 30 }, (_, i) => row(`u${i}`))));
  await vi.waitFor(() => expect(control.isConnected).toBe(false));
  await new Promise((r) => setTimeout(r, 50));
  expect(active()).toBe(elsewhere);
  expect(scroller.scrollTop).toBe(0);
});

it('nested Load more followed by another page moves focus to the first item it added', async () => {
  const d = deferred();
  queue('', null, page([row('f')]));
  queue('f', null, page([row('f:1')], 'c2'));
  queue('f', 'c2', d.promise);
  mount();
  await vi.waitFor(() => expect(mounted!.target.querySelector('button[aria-label="Expand"]')).not.toBeNull());
  mounted!.target.querySelector<HTMLButtonElement>('button[aria-label="Expand"]')!.click();
  await vi.waitFor(() => expect(button('Load more nodes')).toBeDefined());
  const control = button('Load more nodes')!;
  control.focus();
  control.click();
  await vi.waitFor(() => expect(control.getAttribute('aria-disabled')).toBe('true'));
  d.resolve(page([row('f:2'), row('f:3')], 'c3'));
  await vi.waitFor(() => expect(control.isConnected).toBe(false));
  await vi.waitFor(() => expect(active()?.getAttribute('aria-label')).toBe('Expand'));
  expect(active()!.closest('li')).toBe(itemRow('f:2'));
});

it('a page that adds nothing but has more after it moves focus to the tree status line', async () => {
  const d = deferred();
  queue('', null, page([row('t1')], 'c1'));
  queue('', 'c1', d.promise);
  mount();
  await vi.waitFor(() => expect(button('Load more nodes')).toBeDefined());
  const control = button('Load more nodes')!;
  control.focus();
  control.click();
  await vi.waitFor(() => expect(control.getAttribute('aria-disabled')).toBe('true'));
  d.resolve(page([], 'c2'));
  await vi.waitFor(() => expect(control.isConnected).toBe(false));
  await vi.waitFor(() => expect(active()).toBe(mounted!.target.querySelector('[data-testid="tree-note"]')));
  expect(active()!.textContent).toBe('No nodes were added.');
});

it('a failed read whose button was scrolled out of the window leaves the same button mounted and focused, and never says no nodes were added (#3126)', async () => {
  const d = deferred();
  queue('', null, page(Array.from({ length: 40 }, (_, i) => row(`t${i}`)), 'c1'));
  queue('', 'c1', d.promise);
  mount();
  await vi.waitFor(() => expect(mounted!.target.querySelector('[data-testid="tree-scroller"]')).not.toBeNull());
  const scroller = mounted!.target.querySelector<HTMLElement>('[data-testid="tree-scroller"]')!;
  scroller.scrollTop = 40 * 32;
  scroller.dispatchEvent(new Event('scroll'));
  await vi.waitFor(() => expect(button('Load more nodes')).toBeDefined());
  const control = button('Load more nodes')!;
  control.focus();
  control.click();
  await vi.waitFor(() => expect(control.getAttribute('aria-disabled')).toBe('true'));
  scroller.scrollTop = 0;
  scroller.dispatchEvent(new Event('scroll'));
  // portal#3126: the focused row is pinned, so scrolling away never unmounts it.
  expect(control.isConnected).toBe(true);
  d.resolve(failure());
  await vi.waitFor(() => expect(control.getAttribute('aria-disabled')).not.toBe('true'));
  await new Promise((r) => setTimeout(r, 0));
  expect(control.isConnected).toBe(true);
  expect(active()).toBe(control);
  expect(mounted!.target.textContent).not.toContain('No nodes were added.');
});
