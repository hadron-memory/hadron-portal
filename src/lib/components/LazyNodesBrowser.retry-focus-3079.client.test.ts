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
    expect(active()!.getAttribute('tabindex')).toBe('-1');
    expect(mounted!.target.contains(active())).toBe(true);
  });
}
