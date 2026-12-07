/**
 * portal#1700: the restored Nodes tab, on bounded reads. What a server render
 * cannot see: one page per user action, no double append, a retry that keeps
 * what is shown, a bounded DOM as folders and pages accumulate, and a teardown
 * (a memory switch re-keys the component) that leaves nothing in flight.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { captureUnhandledRejections, mountComponent, tick, wait as realWait, type Mounted } from '$lib/test/mountComponent';
import { announcedAlertText } from '$lib/test/announcedAlertText';
import { flushSync } from 'svelte';
import LazyNodesBrowser from './LazyNodesBrowser.svelte';
import { VIEW_STORAGE_PREFIX, viewRecordsKey } from '$lib/table/localStorageViewStore';
import { FILTER_MAX, SEARCH_DEBOUNCE_MS, TAG_MAX, nodesListKey } from '$lib/nodes-tab-views';

// portal#2702: the debounce and Enter waits run on a fake clock, so a CI stall can never fire a timer mid-burst.
// `wait` advances the fake clock when a describe turned it on (useFakeClock) and is the real one otherwise.
let fakeClock = false;
const wait = (ms = 0): Promise<void> => (fakeClock ? vi.advanceTimersByTimeAsync(ms).then(() => undefined) : realWait(ms));
function useFakeClock() {
  beforeEach(() => { vi.useFakeTimers(); fakeClock = true; });
  afterEach(() => { fakeClock = false; vi.useRealTimers(); });
}
// captureUnhandledRejections holds its window open on the REAL clock, so the fake one steps aside for it and returns.
// Switching clocks discards every pending fake timer, so a timer that outlived `fn` (a debounce that survived unmount)
// would vanish before the window opened and the "no later read" pins would pass for nothing: a leak fails here, loudly.
async function captureRejections(fn: () => Promise<void>): Promise<unknown[]> {
  const wasFake = fakeClock;
  try {
    return await captureUnhandledRejections(async () => {
      await fn();
      if (wasFake) {
        const leaked = vi.getTimerCount();
        vi.useRealTimers();
        fakeClock = false;
        expect(leaked, 'fake timers still pending when the clock was handed back').toBe(0);
      }
    });
  } finally {
    if (wasFake) { vi.useFakeTimers(); fakeClock = true; }
  }
}

const MEM = 'mem-1';
// Long enough for the search box's debounce to have fired.
const PAST_DEBOUNCE = SEARCH_DEBOUNCE_MS + 40;
// The refused-pattern alert, named: the tag box keeps empty alert regions mounted too (portal#1627).
const REGEX_ALERT = '[role="alert"][id^="nodes-regex-alert-"]';
const node = (i: number, extra: Record<string, unknown> = {}) => ({
  id: `n${i}`, loc: `a:n${String(i).padStart(4, '0')}`, name: `Node ${i}`, description: null, nodeType: 'info', tags: [], memoryId: MEM,
  memory: { id: MEM, urn: 'hrn:mem:acme.com:m', name: 'M' }, ...extra,
});
const range = (from: number, n: number) => Array.from({ length: n }, (_, i) => node(from + i));

type Reply = { rows: unknown[]; hasMore: boolean } | { invalid: true } | 'fail' | Promise<Response>;
let replies: Record<string, Reply[]>;
let fetched: string[];
const key = (url: string) => url.replace(/^.*\/nodes\//, '');

beforeEach(() => {
  replies = {};
  fetched = [];
  vi.stubGlobal('fetch', async (url: string) => {
    fetched.push(key(url));
    const queue = replies[key(url)] ?? [];
    const next = queue.shift();
    if (next instanceof Promise) return next;
    if (!next || next === 'fail') return new Response(JSON.stringify({ failed: true }), { status: 200 });
    return new Response(JSON.stringify(next), { status: 200 });
  });
  try { window.localStorage.clear(); } catch { /* ignore */ }
});

const mounted: Array<{ unmount: () => void }> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  vi.unstubAllGlobals();
});

async function mount() {
  const m = mountComponent(LazyNodesBrowser as never, { memoryId: MEM } as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await wait(5);
  flushSync();
  return m;
}
const text = (m: Mounted<Record<string, unknown>>) => m.target.textContent ?? '';
const btn = (m: Mounted<Record<string, unknown>>, label: RegExp) =>
  [...m.target.querySelectorAll('button')].find((b) => label.test(b.textContent ?? '')) as HTMLButtonElement | undefined;
const click = async (b: HTMLButtonElement | undefined) => { expect(b).toBeTruthy(); b!.click(); await wait(5); flushSync(); };

describe('Table (default)', () => {
  it('reads ONE page on mount, asks for no more until the reader does, and says the rows are partial', async () => {
    replies[`page?offset=0`] = [{ rows: range(0, 50), hasMore: true }];
    const m = await mount();
    expect(fetched).toEqual(['page?offset=0']);
    expect(text(m)).toContain('Node 0');
    expect(m.target.querySelector('[data-testid="table-partial"]')?.textContent).toMatch(/rows loaded so far, not the whole memory/);
    expect(btn(m, /Load more nodes/)).toBeTruthy();
  });

  it('Load more nodes reads the next offset; rows repeated by offset paging are shown once', async () => {
    replies['page?offset=0'] = [{ rows: range(0, 50), hasMore: true }];
    replies['page?offset=50'] = [{ rows: [...range(48, 2), ...range(50, 10)], hasMore: false }];
    const m = await mount();
    await click(btn(m, /Load more nodes/));
    expect(fetched).toEqual(['page?offset=0', 'page?offset=50']);
    expect(m.target.querySelector('[data-testid="table-partial"]')?.textContent).toMatch(/End of the list\.\s*60 loaded/);
    expect(btn(m, /Load more nodes/)).toBeUndefined();
  });

  it('a second click while a page is in flight does not append it twice', async () => {
    replies['page?offset=0'] = [{ rows: range(0, 50), hasMore: true }];
    let release!: (r: Response) => void;
    replies['page?offset=50'] = [new Promise<Response>((r) => { release = r; }) as never];
    const m = await mount();
    const more = btn(m, /Load more nodes/)!;
    more.click(); more.click();
    await wait(2);
    release(new Response(JSON.stringify({ rows: range(50, 5), hasMore: false }), { status: 200 }));
    await wait(5); flushSync();
    expect(fetched.filter((f) => f === 'page?offset=50')).toHaveLength(1);
    expect(m.target.querySelector('[data-testid="table-partial"]')?.textContent).toMatch(/55 loaded/);
  });

  it('a failed page says so, keeps the rows, and Retry asks for the SAME offset', async () => {
    replies['page?offset=0'] = [{ rows: range(0, 50), hasMore: true }];
    replies['page?offset=50'] = ['fail', { rows: range(50, 3), hasMore: false }];
    const m = await mount();
    await click(btn(m, /Load more nodes/));
    expect(announcedAlertText(m.target)).toMatch(/Could not load this page/);
    expect(text(m)).toContain('Node 0');
    await click(btn(m, /Retry/));
    expect(fetched.filter((f) => f === 'page?offset=50')).toHaveLength(2);
    expect(text(m)).toMatch(/53 loaded/);
  });

  it('a first-page failure is a failure with Retry, never "no nodes"', async () => {
    replies['page?offset=0'] = ['fail'];
    const m = await mount();
    expect(text(m)).toMatch(/Could not load this page/);
    expect(text(m)).not.toMatch(/No matching or visible nodes/);
    expect(btn(m, /Retry/)).toBeTruthy();
  });

  it('an empty page says "no matching or visible nodes", never "this memory is empty"', async () => {
    replies['page?offset=0'] = [{ rows: [], hasMore: false }];
    const m = await mount();
    expect(text(m)).toMatch(/No matching or visible nodes/);
    expect(text(m)).not.toMatch(/memory is empty|no nodes/i);
  });

  it('portal#2378: the empty-page note is announced by a region that exists, empty, while the page loads', async () => {
    let finish!: (v: unknown) => void;
    replies['page?offset=0'] = [new Promise((resolve) => { finish = resolve; }) as never];
    const m = await mount();
    const region = () => m.target.querySelector<HTMLElement>('[data-testid="nodes-tab-none"]');
    const before = region();
    expect(before, 'mounted while the first page is in flight').not.toBeNull();
    expect(before!.getAttribute('role')).toBe('status');
    expect(before!.textContent?.trim()).toBe('');
    finish(new Response(JSON.stringify({ rows: [], hasMore: false }), { status: 200 }));
    await wait(5); flushSync();
    expect(region()).toBe(before);
    expect(before!.textContent).toContain('No matching or visible nodes');
  });

  it('states the listing scope (instruction nodes are in the other view, comments only when chosen) and the offset caveat', async () => {
    replies['page?offset=0'] = [{ rows: range(0, 1), hasMore: false }];
    const m = await mount();
    const scope = m.target.querySelector('[data-testid="nodes-scope"]')?.textContent ?? '';
    expect(scope).toMatch(/Instruction nodes are in the Instructions view, and comments only when you choose them/);
    expect(scope).toMatch(/skip or repeat a row/);
  });

  it('under Instructions the scope line does not say system nodes are left out, and an empty list says where the notes are (portal#2695)', async () => {
    // Any page read answers empty, whatever the query string carries.
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ rows: [], hasMore: false }), { status: 200 }));
    const m = mountComponent(LazyNodesBrowser as never, { memoryId: MEM, view: 'instructions' } as never) as Mounted<Record<string, unknown>>;
    mounted.push(m);
    await wait(5);
    flushSync();
    const scope = m.target.querySelector('[data-testid="nodes-scope"]')?.textContent ?? '';
    expect(scope).toMatch(/Listing live instruction nodes/);
    expect(scope).not.toMatch(/System nodes are not listed/);
    expect(text(m)).toContain('No instructions in this memory. Switch to Knowledge to see its notes.');
  });

  it('links each row to its OWN memory, including an inherited base-memory row', async () => {
    // The server sends memory:null on every inherited node; the row's memoryId is its address.
    const base = node(1, { memoryId: 'mem-base', memory: null, urn: 'hrn:node:acme.com:base:a:n0001' });
    replies['page?offset=0'] = [{ rows: [node(0), base], hasMore: false }];
    const m = await mount();
    const hrefs = [...m.target.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toContain(`/app/memories/${MEM}/nodes/n0`);
    expect(hrefs).toContain('/app/memories/mem-base/nodes/n1');
    expect(hrefs).not.toContain(`/app/memories/${MEM}/nodes/n1`);
    // Only the inherited row carries the marker, and its URN is the node's own.
    expect(m.target.querySelectorAll('[data-testid="node-inherited"]')).toHaveLength(1);
    expect([...m.target.querySelectorAll('[title]')].some((e) => e.getAttribute('title') === 'hrn:node:acme.com:base:a:n0001')).toBe(true);
  });

  it('the Table itself has no local filter box (hideSearch holds; the tab\'s own box is the server search) and labels the empty-loc root node', async () => {
    replies['page?offset=0'] = [{ rows: [node(0), node(1, { loc: '', name: '' })], hasMore: false }];
    const m = await mount();
    expect(m.target.querySelector('[data-testid="table-header"] input')).toBeNull();
    expect(m.target.textContent).toContain('(root node)');
    expect(m.target.querySelectorAll('[data-testid="node-inherited"]')).toHaveLength(0);
  });

  it('the header toggle names only what it holds: Columns, not search or views (#2693)', async () => {
    replies['page?offset=0'] = [{ rows: [node(0)], hasMore: false }];
    const m = await mount();
    const toggle = m.target.querySelector('[data-testid="table-header-toggle"]');
    expect(toggle?.textContent?.trim()).toBe('Columns');
    expect(toggle?.textContent).not.toMatch(/search|views/i);
  });
});

describe('Tree', () => {
  async function mountTree() {
    window.localStorage.setItem('hadron:memoryBrowser:nodesPane', 'tree');
    return mount();
  }
  // portal#2685: a tree page is the server's segments page: rows carry hasNode, the page carries the cursor
  // for the next one.
  const seg = (loc: string, name: string) => ({ id: `segment:${MEM}:${loc}`, loc, name, description: null, nodeType: '', tags: [], memoryId: MEM, hasNode: false });
  const page = (rows: Array<Record<string, unknown>>, more: string | null = null, shadows: Array<{ loc: string; memoryId: string; into: string }> = []) => ({
    rows: rows.map((r) => ({ hasNode: true, ...r })),
    hasMore: more !== null,
    endCursor: more,
    shadows,
  });
  const top = (after: string | null = null) => `children?parent=${after === null ? '' : `&after=${after}`}`;
  const under = (loc: string) => `children?parent=${encodeURIComponent(loc)}`;

  it('reads only the top level on open, says node-less branches are listed and marked, and links to the Table', async () => {
    replies[top()] = [page(range(0, 20), 'c1')];
    const m = await mountTree();
    expect(fetched).toEqual([top()]);
    expect(m.target.querySelector('[data-testid="tree-limit"]')?.textContent).toMatch(/Branches without a node of their own are listed and marked/);
    expect(btn(m, /Open the Table/)).toBeTruthy();
    expect(text(m)).toContain('Node 0');
  });

  // portal#2924: an inherited node shadowed by the own node at one loc is ONE row (joined to the own node), and
  // the nodes the shadowed memory holds BELOW that loc stay reachable under it. The page the server answers for
  // the merged row carries `shadowed`, the memories it replaced.
  describe('a shadowed inherited node (portal#2924)', () => {
    const BASE = 'mem-base';
    const merged = () => {
      const row = node(1, { loc: 'a', name: 'Own a', memoryId: MEM });
      replies[top()] = [page([row], null, [{ loc: 'a', memoryId: BASE, into: MEM }])];
      // The door answers one read for the viewed memory: the children of `a` from both memories.
      replies[under('a')] = [page([
        node(2, { loc: 'a:own', name: 'Own kid', memoryId: MEM }),
        node(3, { loc: 'a:base', name: 'Base kid', memoryId: BASE }),
      ])];
    };

    it('shows one row for the loc, with no node-less branch and no inherited marker on it', async () => {
      merged();
      const m = await mountTree();
      expect(m.target.querySelectorAll('[data-testid="tree-node"]')).toHaveLength(1);
      expect(m.target.querySelectorAll('[data-testid="tree-branch"]')).toHaveLength(0);
      expect(m.target.querySelectorAll('[data-testid="tree-branch-mark"]')).toHaveLength(0);
      expect(text(m)).not.toMatch(/\bshadowed\b/i);
    });

    it('expanding it lists the children of BOTH memories, the shadowed one\'s included', async () => {
      merged();
      const m = await mountTree();
      await click(m.target.querySelector<HTMLButtonElement>('button[aria-label="Expand"]')!);
      expect(text(m)).toContain('Own kid');
      expect(text(m)).toContain('Base kid');
    });

    it('Load more on the merged row keeps the shadowed memory\'s children too', async () => {
      const row = node(1, { loc: 'a', name: 'Own a', memoryId: MEM });
      replies[top()] = [page([row], null, [{ loc: 'a', memoryId: BASE, into: MEM }])];
      replies[under('a')] = [page([node(2, { loc: 'a:own', name: 'Own kid', memoryId: MEM })], 'c1')];
      replies[`${under('a')}&after=c1`] = [page([node(3, { loc: 'a:base', name: 'Base kid', memoryId: BASE })])];
      const m = await mountTree();
      await click(m.target.querySelector<HTMLButtonElement>('button[aria-label="Expand"]')!);
      expect(text(m)).toContain('Own kid');
      await click(btn(m, /Load more nodes/)!);
      expect(text(m)).toContain('Base kid');
    });

    // The segment read pages 20 at a time, own segments first: the page that carries a shadowed segment can come
    // after the page whose row it was folded into, and the row is already on screen (even open) by then.
    it('a shadow named by a later page reaches the row an earlier page showed', async () => {
      replies[top()] = [page([node(1, { loc: 'a', name: 'Own a', memoryId: MEM })], 'c1')];
      replies[top('c1')] = [page([], null, [{ loc: 'a', memoryId: BASE, into: MEM }])];
      replies[under('a')] = [page([
        node(2, { loc: 'a:own', name: 'Own kid', memoryId: MEM }),
        node(3, { loc: 'a:base', name: 'Base kid', memoryId: BASE }),
      ])];
      const m = await mountTree();
      await click(btn(m, /Load more nodes/)!);
      await click(m.target.querySelector<HTMLButtonElement>('button[aria-label="Expand"]')!);
      expect(text(m)).toContain('Own kid');
      expect(text(m)).toContain('Base kid');
    });

    it('a shadow that arrives after the row was opened reloads it, so the shadowed memory\'s children appear', async () => {
      replies[top()] = [page([node(1, { loc: 'a', name: 'Own a', memoryId: MEM })], 'c1')];
      replies[top('c1')] = [page([], null, [{ loc: 'a', memoryId: BASE, into: MEM }])];
      const kids = () => page([
        node(2, { loc: 'a:own', name: 'Own kid', memoryId: MEM }),
        node(3, { loc: 'a:base', name: 'Base kid', memoryId: BASE }),
      ]);
      replies[under('a')] = [kids(), kids()];
      const m = await mountTree();
      await click(m.target.querySelector<HTMLButtonElement>('button[aria-label="Expand"]')!);
      expect(text(m)).not.toContain('Base kid');
      await click(btn(m, /Load more nodes/)!);
      expect(text(m)).toContain('Base kid');
      expect(text(m)).toContain('Own kid');
    });

    it('control: an ordinary row still keeps only its own memory\'s children', async () => {
      const row = node(1, { loc: 'a', name: 'Own a', memoryId: MEM });
      replies[top()] = [page([row])];
      replies[under('a')] = [page([
        node(2, { loc: 'a:own', name: 'Own kid', memoryId: MEM }),
        node(3, { loc: 'a:base', name: 'Base kid', memoryId: BASE }),
      ])];
      const m = await mountTree();
      await click(m.target.querySelector<HTMLButtonElement>('button[aria-label="Expand"]')!);
      expect(text(m)).toContain('Own kid');
      expect(text(m)).not.toContain('Base kid');
    });
  });

  it('a node-less branch is marked, is not a link, and still expands', async () => {
    replies[top()] = [page([node(0), seg('ghost', 'ghost')])];
    replies[under('ghost')] = [page([node(9, { loc: 'ghost:kid', name: 'Ghost kid' })])];
    const m = await mountTree();
    expect(m.target.querySelectorAll('[data-testid="tree-node"]')).toHaveLength(1);
    const branch = m.target.querySelector('[data-testid="tree-branch"]')!;
    expect(branch.textContent).toBe('ghost');
    expect(branch.closest('a')).toBeNull();
    expect(m.target.querySelector('[data-testid="tree-branch-mark"]')?.textContent).toBe('no node');
    const expands = [...m.target.querySelectorAll<HTMLButtonElement>('button[aria-label="Expand"]')];
    await click(expands[1]);
    expect(text(m)).toContain('Ghost kid');
  });

  // portal#2921: a segment both the viewed memory and an inherited one contribute is two rows with one loc.
  // Folder state keyed by loc alone made them one folder: duplicate each keys, and neither row expanded.
  describe('a segment shared by the own and an inherited memory (portal#2921)', () => {
    const OTHER = 'mem-base';
    const shared = () => {
      const own = { ...seg('a', 'a'), id: `segment:${MEM}:a`, memoryId: MEM };
      const inherited = { ...seg('a', 'a'), id: `segment:${OTHER}:a`, memoryId: OTHER };
      replies[top()] = [page([own, inherited])];
      // The door answers one read for the viewed memory: the children of `a` from both memories.
      const kids = () => page([
        node(1, { loc: 'a:n01', name: 'Own kid', memoryId: MEM }),
        node(2, { loc: 'a:a0', name: 'Base kid', memoryId: OTHER }),
      ]);
      replies[under('a')] = [kids(), kids()];
    };
    const expanders = (m: Mounted<Record<string, unknown>>) => [...m.target.querySelectorAll<HTMLButtonElement>('button[aria-label="Expand"]')];
    const labels = (m: Mounted<Record<string, unknown>>) => [...m.target.querySelectorAll('[data-testid="tree-node"], [data-testid="tree-branch"]')].map((e) => e.textContent?.trim());

    it('expands the own row without a duplicate-key error, showing its own children only', async () => {
      shared();
      const errors: unknown[] = [];
      const spy = vi.spyOn(console, 'error').mockImplementation((...a) => { errors.push(a); });
      try {
        const m = await mountTree();
        expect(expanders(m)).toHaveLength(2);
        const before = labels(m).length;
        await click(expanders(m)[0]);
        expect(errors.map(String).join()).not.toMatch(/each_key_duplicate/);
        expect(labels(m).length).toBe(before + 1);
        expect(text(m)).toContain('Own kid');
        expect(text(m)).not.toContain('Base kid');
      } finally {
        spy.mockRestore();
      }
    });

    it('load more uses the cursor and keeps the next child under the own folder', async () => {
      shared();
      replies[under('a')] = [page([node(2, { loc: 'a:base', name: 'Base kid', memoryId: OTHER })], 'c1')];
      replies[`${under('a')}&after=c1`] = [page([node(3, { loc: 'a:own', name: 'Own next', memoryId: MEM }), node(4, { loc: 'a:other', name: 'Base next', memoryId: OTHER })])];
      const m = await mountTree();
      await click(expanders(m)[0]);
      await click(btn(m, /Load more nodes/));
      expect(fetched).toContain(`${under('a')}&after=c1`);
      expect(text(m)).toContain('Own next');
      expect(text(m)).not.toContain('Base next');
      // The tree is a flat, indented list: the paged child must appear between
      // its own parent and the inherited sibling, at the child indentation.
      const rows = [...m.target.querySelectorAll<HTMLElement>('[data-testid="tree-list"] > li')];
      expect(rows.map((row) => ({
        label: row.querySelector('[data-testid="tree-node"], [data-testid="tree-branch"]')?.textContent?.trim(),
        inherited: row.textContent?.includes('inherited') ?? false,
        indent: row.style.paddingLeft,
      }))).toEqual([
        { label: 'a', inherited: false, indent: '8px' },
        { label: 'Own next', inherited: false, indent: '24px' },
        { label: 'a', inherited: true, indent: '8px' },
      ]);
    });

    it('retries a failed shared folder and clears its alert', async () => {
      shared();
      replies[under('a')] = ['fail', page([node(1, { loc: 'a:k', name: 'Recovered', memoryId: MEM })])];
      const m = await mountTree();
      await click(expanders(m)[0]);
      expect(m.target.querySelector('[data-testid="tree-failed"]')?.textContent).toContain('Could not load folder a.');
      await click(btn(m, /Retry/));
      expect(text(m)).toContain('Recovered');
      expect(m.target.querySelector('[data-testid="tree-failed"]')?.textContent).toBe('');
    });

    it('starts both same-loc requests while neither has answered', async () => {
      shared();
      replies[under('a')] = [new Promise<Response>(() => {}), new Promise<Response>(() => {})];
      const m = await mountTree();
      const buttons = expanders(m);
      buttons[0].click(); buttons[1].click();
      await wait(5); flushSync();
      expect(fetched.filter((f) => f === under('a'))).toHaveLength(2);
      expect(m.target.querySelectorAll('[data-testid="tree-loading"] > span')).toHaveLength(2);
    });

    it('a page with only the other memory\'s children and more to come offers Load more, not "No child nodes"', async () => {
      const own = { ...seg('a', 'a'), memoryId: MEM };
      replies[top()] = [page([own, { ...seg('a', 'a'), id: `segment:${OTHER}:a`, memoryId: OTHER }])];
      replies[under('a')] = [page([node(2, { loc: 'a:a0', name: 'Base kid', memoryId: OTHER })], 'c1')];
      const m = await mountTree();
      await click(expanders(m)[0]);
      expect(text(m)).not.toContain('No child nodes');
      expect(btn(m, /Load more nodes/)).toBeTruthy();
    });

    it('each row expands independently: the inherited one opens with its own children, the other stays closed', async () => {
      shared();
      const m = await mountTree();
      await click(expanders(m)[1]);
      expect(text(m)).toContain('Base kid');
      expect(text(m)).not.toContain('Own kid');
      const open = () => [...m.target.querySelectorAll('button[aria-expanded]')].map((b) => b.getAttribute('aria-expanded'));
      expect(open().slice(0, 2)).toEqual(['false', 'true']);
      await click(expanders(m)[0]);
      expect(open()[0]).toBe('true');
      expect(text(m)).toContain('Own kid');
      expect(text(m)).toContain('Base kid');
      expect(fetched.filter((f) => f === under('a'))).toHaveLength(2);
    });
  });

  it('shows the rows in the server order, however the names sort', async () => {
    replies[top()] = [page([node(0, { name: 'Zed' }), seg('mid', 'mid'), node(2, { name: 'Alpha' })])];
    const m = await mountTree();
    const labels = [...m.target.querySelectorAll('[data-testid="tree-node"], [data-testid="tree-branch"]')].map((e) => e.textContent?.trim());
    expect(labels).toEqual(['Zed', 'mid', 'Alpha']);
  });

  it('a loc that names an Object.prototype member opens like any other and does not wedge the Tree', async () => {
    replies[top()] = [page([node(0, { loc: 'constructor', name: 'Ctor' }), node(1, { loc: '__proto__', name: 'Proto' })])];
    replies[under('constructor')] = [page([node(5, { loc: 'constructor:k', name: 'CtorKid' })])];
    const m = await mountTree();
    const expand = () => m.target.querySelector<HTMLButtonElement>('button[aria-label="Expand"]')!;
    await click(expand());
    expect(text(m)).toContain('CtorKid');
    expect(text(m)).toContain('Proto');
    expect(m.target.querySelector('[data-testid="tree-list"]')).toBeTruthy();
  });

  it('a Tree row links to its own memory, an inherited one to its base memory', async () => {
    replies[top()] = [page([node(0), node(1, { memoryId: 'mem-base', memory: null })])];
    const m = await mountTree();
    const hrefs = [...m.target.querySelectorAll('[data-testid="tree-node"]')].map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual([`/app/memories/${MEM}/nodes/n0`, '/app/memories/mem-base/nodes/n1']);
  });

  it('expanding a folder reads that folder once; collapse and re-expand reads nothing more', async () => {
    replies[top()] = [page(range(0, 3))];
    replies[under('a:n0000')] = [page([node(100, { loc: 'a:n0000:c1', name: 'Child 1' })])];
    const m = await mountTree();
    const expand = () => m.target.querySelector<HTMLButtonElement>('button[aria-label="Expand"]');
    await click(expand()!);
    expect(text(m)).toContain('Child 1');
    await click(m.target.querySelector<HTMLButtonElement>('button[aria-label="Collapse"]')!);
    expect(text(m)).not.toContain('Child 1');
    await click(expand()!);
    expect(text(m)).toContain('Child 1');
    expect(fetched.filter((f) => f.includes('n0000'))).toHaveLength(1);
  });

  it('a folder with no children says so; a failed folder keeps the rows and retries the same page', async () => {
    replies[top()] = [page(range(0, 2))];
    replies[under('a:n0000')] = [page([])];
    replies[under('a:n0001')] = ['fail', page([node(7, { loc: 'a:n0001:k', name: 'Kid' })])];
    const m = await mountTree();
    const expands = () => [...m.target.querySelectorAll<HTMLButtonElement>('button[aria-label="Expand"]')];
    await click(expands()[0]);
    expect(text(m)).toContain('No child nodes');
    await click(expands()[0]);
    expect(text(m)).toContain('Could not load this page');
    expect(text(m)).toContain('Node 0');
    await click(btn(m, /Retry/));
    expect(text(m)).toContain('Kid');
  });

  it('Load more follows the cursor and the node offset, and dedupes a repeated row', async () => {
    replies[top()] = [page(range(0, 20), 'c1')];
    replies[top('c1')] = [page([node(19), ...range(20, 2)])];
    const m = await mountTree();
    await click(btn(m, /Load more nodes/));
    expect(fetched).toEqual([top(), top('c1')]);
    expect(m.target.querySelectorAll('[data-testid="tree-node"]')).toHaveLength(22);
  });

  it('a parent with more than 20 branches shows every one, node-less ones included', async () => {
    const mixed = (from: number, n: number) => Array.from({ length: n }, (_, i) => ((from + i) % 3 === 0 ? seg(`s${from + i}`, `seg ${from + i}`) : node(from + i)));
    replies[top()] = [page(mixed(0, 20), 'c1')];
    replies[top('c1')] = [page(mixed(20, 20), 'c2')];
    replies[top('c2')] = [page(mixed(40, 5))];
    const m = await mountTree();
    const scroller = m.target.querySelector<HTMLElement>('[data-testid="tree-scroller"]')!;
    const toEnd = () => { Object.defineProperty(scroller, 'scrollTop', { value: 1e9, configurable: true }); scroller.dispatchEvent(new Event('scroll')); flushSync(); };
    toEnd();
    await click(btn(m, /Load more nodes/));
    toEnd();
    await click(btn(m, /Load more nodes/));
    toEnd();
    // every page was asked from the cursor the one before returned: nothing was skipped
    expect(fetched).toEqual([top(), top('c1'), top('c2')]);
    expect(btn(m, /Load more nodes/)).toBeUndefined();
    const ul = m.target.querySelector<HTMLElement>('[data-testid="tree-list"]')!;
    expect(parseInt(ul.style.height, 10)).toBe(45 * 32);
  });

  it('keeps the DOM bounded as pages accumulate (windowed rows)', async () => {
    replies[top()] = [page(range(0, 20), 'c1')];
    for (let p = 1; p <= 40; p++) replies[top(`c${p}`)] = [page(range(p * 20, 20), p < 40 ? `c${p + 1}` : null)];
    const m = await mountTree();
    const scroller = m.target.querySelector<HTMLElement>('[data-testid="tree-scroller"]')!;
    const toEnd = () => { Object.defineProperty(scroller, 'scrollTop', { value: 1e9, configurable: true }); scroller.dispatchEvent(new Event('scroll')); flushSync(); };
    for (let p = 1; p <= 40; p++) {
      // The Load more nodes row is the last row: a reader scrolls to it, and only then is it mounted.
      toEnd();
      await click(btn(m, /Load more nodes/));
    }
    expect(m.target.querySelectorAll('[data-testid="tree-node"]').length).toBeLessThan(80);
    // ...while every loaded row is still counted in the scroller's height
    const ul = m.target.querySelector<HTMLElement>('[data-testid="tree-list"]')!;
    expect(parseInt(ul.style.height, 10)).toBeGreaterThan(800 * 32);
  });

  it('an empty top level says "no matching or visible nodes"', async () => {
    replies[top()] = [page([])];
    const m = await mountTree();
    expect(text(m)).toMatch(/No matching or visible nodes/);
    expect(text(m)).not.toMatch(/memory is empty/i);
  });

  it('labels an inherited row and a root (empty-loc) node', async () => {
    replies[top()] = [page([node(0, { loc: '', name: '' }), node(1, { memoryId: 'mem-base' })])];
    const m = await mountTree();
    expect(text(m)).toContain('(root node)');
    expect(text(m)).toContain('inherited');
  });
});

describe('content search (#2693)', () => {
  useFakeClock();
  const box = (m: Mounted<Record<string, unknown>>) => m.target.querySelector('[data-testid="nodes-search"]') as HTMLInputElement;
  const type = async (m: Mounted<Record<string, unknown>>, v: string, settle = PAST_DEBOUNCE) => {
    const el = box(m);
    el.value = v;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    await wait(settle);
    flushSync();
  };
  const found = (rows: unknown[], hasMore = false) => ({ rows, hasMore });

  // portal#2803: the other waits derive from SEARCH_DEBOUNCE_MS, so this one case states the delay in numbers.
  it('reads 300 ms after the last input, not before', async () => {
    replies['page?offset=0'] = [found(range(0, 1))];
    replies['page?offset=0&q=zeta'] = [found(range(0, 1))];
    const m = await mount();
    await type(m, 'zeta', 299);
    expect(fetched).toEqual(['page?offset=0']);
    await wait(1);
    expect(fetched).toEqual(['page?offset=0', 'page?offset=0&q=zeta']);
  });

  it('has an accessibly named search box that asks the SERVER (debounced, one read for a burst), never filtering loaded rows', async () => {
    replies['page?offset=0'] = [found(range(0, 3))];
    replies['page?offset=0&q=zeta'] = [found([node(7, { name: 'Zeta hit' })])];
    const m = await mount();
    expect(box(m).getAttribute('aria-label')).toBeTruthy();
    // typing the first letters does not read yet; only the settled text does, once
    for (const v of ['z', 'ze', 'zet', 'zeta']) { box(m).value = v; box(m).dispatchEvent(new Event('input', { bubbles: true })); await wait(20); }
    expect(fetched).toEqual(['page?offset=0']);
    await wait(PAST_DEBOUNCE);
    flushSync();
    expect(fetched).toEqual(['page?offset=0', 'page?offset=0&q=zeta']);
    // the old loaded rows are gone: the list is the server's answer, not a local filter
    expect(text(m)).toContain('Zeta hit');
    expect(text(m)).not.toContain('Node 0');
    expect(text(m)).toMatch(/Searched the whole memory for “zeta”/);
  });

  it('pages a search with q kept, and Clear returns to the normal paged list', async () => {
    replies['page?offset=0'] = [found(range(0, 2)), found(range(0, 2))];
    replies['page?offset=0&q=a'] = [found(range(10, 50), true)];
    replies['page?offset=50&q=a'] = [found(range(60, 2))];
    const m = await mount();
    await type(m, 'a');
    await click(btn(m, /Load more nodes/));
    expect(fetched.slice(-1)).toEqual(['page?offset=50&q=a']);
    await click(m.target.querySelector('[data-testid="nodes-search-clear"]') as HTMLButtonElement);
    expect(fetched.slice(-1)).toEqual(['page?offset=0']);
    expect(box(m).value).toBe('');
    expect(text(m)).toContain('Node 0');
  });

  it('a stale answer to an older search never lands, even while the newer read is still pending', async () => {
    let releaseOld!: (r: Response) => void;
    let releaseNew!: (r: Response) => void;
    replies['page?offset=0'] = [found(range(0, 1))];
    replies['page?offset=0&q=old'] = [new Promise<Response>((r) => { releaseOld = r; }) as never];
    replies['page?offset=0&q=new'] = [new Promise<Response>((r) => { releaseNew = r; }) as never];
    const m = await mount();
    await type(m, 'old');
    await type(m, 'new');
    releaseOld(new Response(JSON.stringify(found([node(8, { name: 'Stale answer' })])), { status: 200 }));
    await wait(10);
    flushSync();
    expect(text(m)).not.toContain('Stale answer');
    releaseNew(new Response(JSON.stringify(found([node(9, { name: 'Fresh answer' })])), { status: 200 }));
    await wait(10);
    flushSync();
    expect(text(m)).toContain('Fresh answer');
    expect(text(m)).not.toContain('Stale answer');
  });

  it('a failed search says it failed, offers Retry, and is never "no nodes match"', async () => {
    replies['page?offset=0'] = [found(range(0, 1))];
    replies['page?offset=0&q=boom'] = ['fail', found([node(5, { name: 'Recovered' })])];
    const m = await mount();
    await type(m, 'boom');
    expect(text(m)).toMatch(/Could not load this page/);
    expect(text(m)).not.toMatch(/No nodes match/);
    await click(btn(m, /Retry/));
    expect(text(m)).toContain('Recovered');
  });

  it('a search with no hit says it searched the whole memory', async () => {
    replies['page?offset=0'] = [found(range(0, 1))];
    replies['page?offset=0&q=nothing'] = [found([])];
    const m = await mount();
    await type(m, 'nothing');
    expect(text(m)).toMatch(/No nodes match “nothing” anywhere in this memory/);
  });

  it('an unmount with a search in flight, or a debounce pending, leaves no rejection and no later read', async () => {
    let release!: (r: Response) => void;
    replies['page?offset=0'] = [found(range(0, 1))];
    replies['page?offset=0&q=gone'] = [new Promise<Response>((r) => { release = r; }) as never];
    const rejections = await captureRejections(async () => {
      const m = mountComponent(LazyNodesBrowser as never, { memoryId: MEM } as never) as Mounted<Record<string, unknown>>;
      await wait(5);
      flushSync();
      await type(m, 'gone');
      m.unmount();
      release(new Response(JSON.stringify(found(range(0, 3))), { status: 200 }));
      await wait(10);
    });
    expect(rejections).toEqual([]);
    expect(fetched).toEqual(['page?offset=0', 'page?offset=0&q=gone']);

    fetched.length = 0;
    const m2 = mountComponent(LazyNodesBrowser as never, { memoryId: MEM } as never) as Mounted<Record<string, unknown>>;
    replies['page?offset=0'] = [found(range(0, 1))];
    await wait(5);
    flushSync();
    box(m2).value = 'late';
    box(m2).dispatchEvent(new Event('input', { bubbles: true }));
    m2.unmount();
    await wait(PAST_DEBOUNCE);
    expect(fetched).not.toContain('page?offset=0&q=late');
  });
});

describe('filters and sort (#2693 step 1)', () => {
  useFakeClock();
  const found = (rows: unknown[], hasMore = false) => ({ rows, hasMore });
  const q = (m: Mounted<Record<string, unknown>>, id: string) => m.target.querySelector(`[data-testid="${id}"]`) as HTMLElement;
  const pick = async (el: HTMLSelectElement, value: string) => { el.value = value; el.dispatchEvent(new Event('change', { bubbles: true })); await wait(5); flushSync(); };

  it('every control is a server read with the criteria in the URL; nothing is filtered locally', async () => {
    replies['page?offset=0'] = [found(range(0, 2))];
    replies['page?offset=0&type=prompt'] = [found([node(5, { name: 'Only prompt' })])];
    replies['page?offset=0&type=prompt&mine=1'] = [found([node(6, { name: 'Mine prompt' })])];
    replies['page?offset=0&type=prompt&changed=7d&mine=1'] = [found([node(7, { name: 'Recent mine' })])];
    replies['page?offset=0&type=prompt&changed=7d&mine=1&sort=updated'] = [found([node(8, { name: 'Sorted' })])];
    const m = await mount();
    await click(q(m, 'nodes-type-prompt') as HTMLButtonElement);
    expect(q(m, 'nodes-type-prompt').getAttribute('aria-pressed')).toBe('true');
    expect(text(m)).toContain('Only prompt');
    expect(text(m)).not.toContain('Node 0');
    await click(q(m, 'nodes-mine') as HTMLButtonElement);
    await pick(q(m, 'nodes-changed') as HTMLSelectElement, '7d');
    await pick(q(m, 'nodes-sort') as HTMLSelectElement, 'updated');
    expect(fetched.slice(-1)).toEqual(['page?offset=0&type=prompt&changed=7d&mine=1&sort=updated']);
    expect(text(m)).toContain('Sorted');
    expect(text(m)).toMatch(/Filtered the whole memory/);
  });

  it('the scope control reads comments from the server: default content only, the request carries scope, comment rows show as comments, and Clear returns to the plain list', async () => {
    const comment = { id: 'c1', isTopLevel: true, state: 'OPEN', anchorRevision: 2, deleted: false, author: { kind: 'USER', user: { id: 'u', handle: 'h', name: 'Hana', urn: null }, agent: null, worker: null, app: null }, target: { id: 't', name: 'Target node', nodeType: 'info', revSeq: 3, urn: 'hrn:node:acme.com:m:t' } };
    replies['page?offset=0'] = [found(range(0, 1)), found(range(0, 1))];
    replies['page?offset=0&scope=comments'] = [found([node(9, { name: 'A comment', nodeType: 'comment', comment })])];
    const m = await mount();
    const scope = q(m, 'nodes-scope-select') as HTMLSelectElement;
    expect(scope.value).toBe('');
    expect([...scope.options].map((o) => o.value)).toEqual(['', 'comments', 'all']);
    await pick(scope, 'comments');
    expect(fetched.slice(-1)).toEqual(['page?offset=0&scope=comments']);
    expect(text(m)).toContain('Target node');
    expect(text(m)).not.toContain('Node 0');
    await click(q(m, 'nodes-search-clear') as HTMLButtonElement);
    expect(fetched.slice(-1)).toEqual(['page?offset=0']);
    expect((q(m, 'nodes-scope-select') as HTMLSelectElement).value).toBe('');
  });

  it('a failed comments read offers Retry and the same read again; it is never shown as no results', async () => {
    replies['page?offset=0'] = [found(range(0, 1))];
    replies['page?offset=0&scope=comments'] = ['fail', found([node(9, { name: 'A comment' })])];
    const m = await mount();
    await pick(q(m, 'nodes-scope-select') as HTMLSelectElement, 'comments');
    expect(announcedAlertText(m.target)).toContain('Could not load');
    expect(text(m)).not.toMatch(/No nodes/);
    await click(m.target.querySelector('[role="alert"] button') as HTMLButtonElement);
    expect(fetched.slice(-2)).toEqual(['page?offset=0&scope=comments', 'page?offset=0&scope=comments']);
    expect(text(m)).toContain('A comment');
  });

  it('tags are added with Enter, shown as chips, sent as repeated params, removed from the chip, and capped', async () => {
    replies['page?offset=0'] = [found(range(0, 1))];
    replies['page?offset=0&tag=alpha'] = [found([node(3)])];
    replies['page?offset=0&tag=alpha&tag=beta'] = [found([node(4)])];
    replies['page?offset=0&tag=beta'] = [found([node(5)])];
    const m = await mount();
    const input = q(m, 'nodes-tag-input') as HTMLInputElement;
    expect(input.maxLength).toBe(100);
    for (const tag of ['alpha', 'alpha', 'beta']) {
      input.value = tag;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await wait(5);
      flushSync();
    }
    expect(fetched.filter((f) => f.includes('tag='))).toEqual(['page?offset=0&tag=alpha', 'page?offset=0&tag=alpha&tag=beta']);
    expect([...m.target.querySelectorAll('[data-testid="nodes-tag-chip"]')].map((c) => c.textContent?.replace('×', '').trim())).toEqual(['alpha', 'beta']);
    await click(m.target.querySelector('[aria-label="Remove tag alpha"]') as HTMLButtonElement);
    expect(fetched.slice(-1)).toEqual(['page?offset=0&tag=beta']);
  });

  it('Best match needs a text search: disabled without one, and dropped when the text is cleared', async () => {
    replies['page?offset=0'] = [found(range(0, 1)), found(range(0, 1))];
    replies['page?offset=0&q=zeta'] = [found([node(2)])];
    replies['page?offset=0&q=zeta&sort=relevance'] = [found([node(3)])];
    const m = await mount();
    const sort = q(m, 'nodes-sort') as HTMLSelectElement;
    expect((sort.querySelector('option[value="relevance"]') as HTMLOptionElement).disabled).toBe(true);
    const box = q(m, 'nodes-search') as HTMLInputElement;
    box.value = 'zeta';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    await wait(PAST_DEBOUNCE);
    flushSync();
    expect((sort.querySelector('option[value="relevance"]') as HTMLOptionElement).disabled).toBe(false);
    await pick(sort, 'relevance');
    await click(q(m, 'nodes-search-clear') as HTMLButtonElement);
    expect(fetched.slice(-1)).toEqual(['page?offset=0']);
    expect((q(m, 'nodes-sort') as HTMLSelectElement).value).toBe('');
  });

  it('a filter with no hit says so for the whole memory; a failed filter is a retry, never that', async () => {
    replies['page?offset=0'] = [found(range(0, 1))];
    replies['page?offset=0&type=chat'] = [found([])];
    replies['page?offset=0&type=chat&type=data'] = ['fail', found([node(9, { name: 'Back' })])];
    const m = await mount();
    await click(q(m, 'nodes-type-chat') as HTMLButtonElement);
    expect(text(m)).toMatch(/No nodes in this memory match these filters/);
    await click(q(m, 'nodes-type-data') as HTMLButtonElement);
    expect(text(m)).toMatch(/Could not load this page/);
    expect(text(m)).not.toMatch(/match these filters/);
    await click(btn(m, /Retry/));
    expect(text(m)).toContain('Back');
  });

  it('a stale answer to an older filter never lands while the newer read is pending', async () => {
    let releaseOld!: (r: Response) => void;
    replies['page?offset=0'] = [found(range(0, 1))];
    replies['page?offset=0&type=info'] = [new Promise<Response>((r) => { releaseOld = r; }) as never];
    replies['page?offset=0&type=info&type=data'] = [new Promise<Response>(() => {}) as never];
    const m = await mount();
    await click(q(m, 'nodes-type-info') as HTMLButtonElement);
    await click(q(m, 'nodes-type-data') as HTMLButtonElement);
    releaseOld(new Response(JSON.stringify(found([node(8, { name: 'Stale filter answer' })])), { status: 200 }));
    await wait(10);
    flushSync();
    expect(text(m)).not.toContain('Stale filter answer');
  });
});

describe('status line and tag box (#2696 blind P2, P3s)', () => {
  useFakeClock();
  const found = (rows: unknown[], hasMore = false) => ({ rows, hasMore });
  const q = (m: Mounted<Record<string, unknown>>, id: string) => m.target.querySelector(`[data-testid="${id}"]`) as HTMLElement;
  const CAVEAT = /apply to the rows loaded so far/;

  it('while a narrowed read is loading, or has failed, the plain-list caveat is not shown; it says it is searching the whole memory', async () => {
    replies['page?offset=0'] = [found(range(0, 3), true)];
    replies['page?offset=0&type=data'] = [new Promise<Response>(() => {}) as never];
    replies['page?offset=0&type=chat'] = ['fail'];
    const m = await mount();
    expect(q(m, 'table-partial').textContent).toMatch(CAVEAT);
    await click(q(m, 'nodes-type-data') as HTMLButtonElement);
    expect(q(m, 'table-partial').textContent).not.toMatch(CAVEAT);
    expect(q(m, 'table-partial').textContent).toMatch(/Searching the whole memory/);
    await click(q(m, 'nodes-type-data') as HTMLButtonElement);
    await click(q(m, 'nodes-type-chat') as HTMLButtonElement);
    expect(text(m)).toMatch(/Could not load this page/);
    expect(q(m, 'table-partial').textContent).not.toMatch(CAVEAT);
  });

  const addTags = async (m: Mounted<Record<string, unknown>>, tags: string[]) => {
    const input = q(m, 'nodes-tag-input') as HTMLInputElement;
    for (const tag of tags) {
      input.value = tag;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await wait(2);
      flushSync();
    }
  };

  it('a 21st tag is never sent and the box says the limit is reached', async () => {
    replies['page?offset=0'] = [found(range(0, 1))];
    for (let i = 1; i <= 20; i++) replies[`page?offset=0&${Array.from({ length: i }, (_, j) => `tag=t${j}`).join('&')}`] = [found(range(0, 1))];
    const m = await mount();
    await addTags(m, Array.from({ length: 21 }, (_, i) => `t${i}`));
    expect(m.target.querySelectorAll('[data-testid="nodes-tag-chip"]')).toHaveLength(20);
    expect(fetched.some((f) => f.includes('tag=t20'))).toBe(false);
    expect(q(m, 'nodes-tag-limit')).toBeTruthy();
  });

  it('a tag with a control character is refused in the box, so no 400 Retry can be offered', async () => {
    replies['page?offset=0'] = [found(range(0, 1))];
    const m = await mount();
    await addTags(m, ['bad\u0000tag', 'tab\there']);
    expect(m.target.querySelectorAll('[data-testid="nodes-tag-chip"]')).toHaveLength(0);
    expect(fetched).toEqual(['page?offset=0']);
  });

  it('Enter runs the search at once, without waiting out the debounce', async () => {
    replies['page?offset=0'] = [found(range(0, 1))];
    replies['page?offset=0&q=now'] = [found([node(4, { name: 'Immediate' })])];
    const m = await mount();
    const box = q(m, 'nodes-search') as HTMLInputElement;
    box.value = 'now';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await wait(20);
    flushSync();
    expect(fetched.slice(-1)).toEqual(['page?offset=0&q=now']);
    expect(text(m)).toContain('Immediate');
    await wait(PAST_DEBOUNCE);
    expect(fetched.filter((f) => f === 'page?offset=0&q=now')).toHaveLength(1);
  });

  it('the type buttons offer exactly the types the door allow-lists', async () => {
    replies['page?offset=0'] = [found(range(0, 1))];
    const m = await mount();
    const offered = [...m.target.querySelectorAll('[data-testid^="nodes-type-"]')].map((b) => b.getAttribute('data-testid')!.replace('nodes-type-', ''));
    const { FILTERABLE_NODE_TYPES } = await import('$lib/server/nodes-tab-pages');
    expect(offered).toEqual([...FILTERABLE_NODE_TYPES]);
  });
});

describe('a filter change while page 2 is in flight (#2693 amended gate)', () => {
  useFakeClock();
  it('resets to offset 0 and the old page 2 is never appended to the new list', async () => {
    let releaseOld!: (r: Response) => void;
    replies['page?offset=0'] = [{ rows: range(0, 50), hasMore: true }];
    replies['page?offset=50'] = [new Promise<Response>((r) => { releaseOld = r; }) as never];
    replies['page?offset=0&type=data'] = [{ rows: [node(900, { name: 'Filtered first page' })], hasMore: false }];
    const m = await mount();
    await click(btn(m, /Load more nodes/));
    const type = m.target.querySelector('[data-testid="nodes-type-data"]') as HTMLButtonElement;
    await click(type);
    releaseOld(new Response(JSON.stringify({ rows: range(50, 50), hasMore: true }), { status: 200 }));
    await wait(10);
    flushSync();
    expect(fetched.slice(-1)).toEqual(['page?offset=0&type=data']);
    expect(text(m)).toContain('Filtered first page');
    expect(text(m)).not.toContain('Node 50');
    expect(text(m)).toMatch(/1 loaded/);
  });
});

describe('teardown', () => {
  it('a memory switch (unmount) with a read in flight leaves no rejection and no later read', async () => {
    let release!: (r: Response) => void;
    replies['page?offset=0'] = [new Promise<Response>((r) => { release = r; }) as never];
    const rejections = await captureRejections(async () => {
      const m = mountComponent(LazyNodesBrowser as never, { memoryId: MEM } as never) as Mounted<Record<string, unknown>>;
      await tick();
      m.unmount();
      release(new Response(JSON.stringify({ rows: range(0, 3), hasMore: true }), { status: 200 }));
      await wait(10);
    });
    expect(rejections).toEqual([]);
    expect(fetched).toEqual(['page?offset=0']);
  });
});

describe('saved views on the Nodes tab (#2705)', () => {
  useFakeClock();
  const q = (m: Mounted<Record<string, unknown>>, id: string) => m.target.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
  async function mountAs(viewerId: string) {
    const m = mountComponent(LazyNodesBrowser as never, { memoryId: MEM, viewerId } as never) as Mounted<Record<string, unknown>>;
    mounted.push(m);
    await wait(10);
    flushSync();
    return m;
  }
  // Seeding goes through the store's own key builders (#2713 item 2), so a
  // storage-prefix change is not silently ignored by a hand-built test key.
  const seed = (viewerId: string, view: Record<string, unknown>) => {
    window.localStorage.setItem(viewRecordsKey(nodesListKey(viewerId, MEM)), JSON.stringify([{ id: 'v1', name: 'Mine', isDefault: true, createdAt: 't', updatedAt: 't', view }]));
  };
  const filters = (c: Array<{ id: string; value: unknown }>) => ({ sorting: [], columnFilters: c, globalFilter: '', columnVisibility: {}, columnOrder: [], columnSizing: {}, pagination: { pageIndex: 0, pageSize: 25 } });

  it('no viewer id means no strip and no storage key', async () => {
    replies['page?offset=0'] = [{ rows: range(0, 3), hasMore: false }];
    const m = await mountAs('');
    expect(text(m)).not.toMatch(/New view/i);
    expect(Object.keys(window.localStorage).filter((k) => k.startsWith(VIEW_STORAGE_PREFIX))).toEqual([]);
  });

  it('a saved view is applied on mount as the same bounded, offset-paged read as typing it', async () => {
    seed('u1', filters([{ id: 'q', value: 'auth' }, { id: 'types', value: ['info'] }]));
    replies['page?offset=0&q=auth&type=info'] = [{ rows: range(0, 2), hasMore: false }];
    const m = await mountAs('u1');
    // exactly one read, the view's: no plain first read that the view then replaces
    expect(fetched).toEqual(['page?offset=0&q=auth&type=info']);
    expect((q(m, 'nodes-search') as HTMLInputElement).value).toBe('auth');
    expect(text(m)).toContain('Mine');
  });

  it('a saved regex view reloads with the Regular expression box ticked, and editing the pattern waits for Enter', async () => {
    seed('u1', filters([{ id: 'q', value: 'a.b' }, { id: 'regex', value: true }]));
    replies['page?offset=0&q=a.b&mode=regex'] = [{ rows: range(0, 2), hasMore: false }];
    const m = await mountAs('u1');
    expect(fetched).toEqual(['page?offset=0&q=a.b&mode=regex']);
    expect((q(m, 'nodes-regex') as HTMLInputElement).checked).toBe(true);
    // editing the pattern must not read until Enter (the tick is what holds the debounce off)
    const box = q(m, 'nodes-search') as HTMLInputElement;
    box.value = 'a.bc';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    await wait(PAST_DEBOUNCE);
    expect(fetched).toEqual(['page?offset=0&q=a.b&mode=regex']);
  });

  it('two users in one browser storage never see or apply each other\'s views', async () => {
    seed('u1', filters([{ id: 'q', value: 'secret-keyword' }]));
    replies['page?offset=0'] = [{ rows: range(0, 2), hasMore: false }];
    const m = await mountAs('u2');
    expect(text(m)).not.toContain('Mine');
    expect(fetched.join(' ')).not.toContain('secret-keyword');
    expect((q(m, 'nodes-search') as HTMLInputElement).value).toBe('');
  });

  it('a view whose read fails is a retryable error, never "no results"', async () => {
    seed('u1', filters([{ id: 'q', value: 'gone' }]));
    replies['page?offset=0&q=gone'] = ['fail', { rows: range(0, 1), hasMore: false }];
    const m = await mountAs('u1');
    expect(announcedAlertText(m.target)).toMatch(/Could not load/);
    expect(text(m)).not.toMatch(/No nodes match/);
    await click(btn(m, /^Retry$/));
    expect(fetched.filter((f) => f === 'page?offset=0&q=gone')).toHaveLength(2);
    expect(text(m)).toContain('Node 0');
  });

  it('a default view that only holds columns still reads the list once', async () => {
    seed('u1', filters([]));
    replies['page?offset=0'] = [{ rows: range(0, 2), hasMore: false }];
    const m = await mountAs('u1');
    expect(fetched).toEqual(['page?offset=0']);
    expect(text(m)).toContain('Node 0');
  });

  it('a malformed stored record (null filter entry, non-array slices) never kills the strip or the list', async () => {
    window.localStorage.setItem(viewRecordsKey(nodesListKey('u1', MEM)), JSON.stringify([
      { id: 'v1', name: 'Odd', isDefault: true, createdAt: 't', updatedAt: 't', view: { ...filters([]), columnFilters: [null, 7, { id: 'q', value: 'x' }], sorting: 'nope' } },
    ]));
    replies['page?offset=0&q=x'] = [{ rows: range(0, 1), hasMore: false }];
    const rejections = await captureRejections(async () => { await mountAs('u1'); });
    expect(rejections).toEqual([]);
    expect(fetched).toEqual(['page?offset=0&q=x']);
  });

  it('a new search goes back to page one, not an empty later page', async () => {
    replies['page?offset=0'] = [{ rows: range(0, 60), hasMore: false }];
    replies['page?offset=0&q=zz'] = [{ rows: range(100, 60), hasMore: false }];
    const m = await mountAs('u1');
    await click(btn(m, /^Next$/));
    expect(text(m)).toContain('Node 25');
    const box = q(m, 'nodes-search') as HTMLInputElement;
    box.value = 'zz'; box.dispatchEvent(new Event('input', { bubbles: true }));
    await wait(PAST_DEBOUNCE); flushSync();
    expect(text(m)).toContain('Node 100');
    expect(btn(m, /^Previous$/)?.disabled).toBe(true);
  });

  // portal#2781: applying a view starts the tag box over.
  it.each([
    ['duplicate', 'x', 'nodes-tag-duplicate', /already applied/],
    ['refusal', 'bad\u0000tag', 'nodes-tag-refused', /cannot contain a tab or other control character/],
  ] as const)('applying a saved view retires the tag %s message', async (_kind, second, testid, message) => {
    window.localStorage.setItem(viewRecordsKey(nodesListKey('u1', MEM)), JSON.stringify([
      { id: 'v1', name: 'Mine', isDefault: false, createdAt: 't', updatedAt: 't', view: filters([{ id: 'types', value: ['info'] }]) },
    ]));
    replies['page?offset=0'] = [{ rows: range(0, 1), hasMore: false }];
    replies['page?offset=0&tag=x'] = [{ rows: range(0, 1), hasMore: false }];
    replies['page?offset=0&type=info'] = [{ rows: range(0, 1), hasMore: false }];
    const m = await mountAs('u1');
    const input = q(m, 'nodes-tag-input') as HTMLInputElement;
    for (const value of ['x', second]) {
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await wait(5);
      flushSync();
    }
    expect(q(m, testid)?.textContent).toMatch(message);
    expect(input.value).toBe(second);
    await click(btn(m, /^Mine$/));
    expect(fetched.slice(-1)).toEqual(['page?offset=0&type=info']);
    expect(input.value).toBe('');
    expect(q(m, testid)?.textContent).toBe('');
    expect(input.getAttribute('aria-invalid')).toBeNull();
    expect(input.getAttribute('aria-describedby')).toBeNull();
  });

  // portal#2803: on its own, because submitting a tag empties the box and typing retires a message.
  it('applying a saved view empties an unsubmitted tag draft', async () => {
    window.localStorage.setItem(viewRecordsKey(nodesListKey('u1', MEM)), JSON.stringify([
      { id: 'v1', name: 'Mine', isDefault: false, createdAt: 't', updatedAt: 't', view: filters([{ id: 'types', value: ['info'] }]) },
    ]));
    replies['page?offset=0'] = [{ rows: range(0, 1), hasMore: false }];
    replies['page?offset=0&type=info'] = [{ rows: range(0, 1), hasMore: false }];
    const m = await mountAs('u1');
    const input = q(m, 'nodes-tag-input') as HTMLInputElement;
    input.value = 'half-typed';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await click(btn(m, /^Mine$/));
    expect(fetched.slice(-1)).toEqual(['page?offset=0&type=info']);
    expect(input.value).toBe('');
  });

  it('the strip stays when a view finds nothing', async () => {
    seed('u1', filters([{ id: 'q', value: 'zzz' }]));
    replies['page?offset=0&q=zzz'] = [{ rows: [], hasMore: false }];
    const m = await mountAs('u1');
    expect(text(m)).toContain('Mine');
    expect(text(m)).toMatch(/No nodes match/);
  });

  // #2713 item 8: the scope=all empty state must name BOTH kinds the scope
  // searched. The old copy said "Nothing in this memory matches" — true for
  // every scope, and so for the widest one it understates what came back empty.
  it('an empty answer under a widened scope says both kinds were searched (a pattern)', async () => {
    seed('u1', filters([{ id: 'q', value: 'zzz' }, { id: 'scope', value: 'all' }]));
    replies['page?offset=0&q=zzz&scope=all'] = [{ rows: [], hasMore: false }];
    const m = await mountAs('u1');
    expect(text(m)).toMatch(/No nodes or comments in this memory match/);
    expect(text(m)).not.toMatch(/Nothing in this memory matches/);
  });

  it('an empty answer under a widened scope says both kinds were searched (filters)', async () => {
    seed('u1', filters([{ id: 'scope', value: 'all' }]));
    replies['page?offset=0&scope=all'] = [{ rows: [], hasMore: false }];
    const m = await mountAs('u1');
    expect(text(m)).toMatch(/No nodes or comments in this memory match/);
    expect(text(m)).not.toMatch(/Nothing in this memory matches/);
  });

  // #2713 item 3: a view is edited with the same controls it was built from,
  // so an applied view has to SHOW there — a reader must see what is running.
  it('an applied view\'s types, tags, changed, mine and scope show in the filter controls', async () => {
    seed('u1', filters([
      { id: 'q', value: 'auth' },
      { id: 'types', value: ['info', 'reference'] },
      { id: 'tags', value: ['alpha'] },
      { id: 'changed', value: '7d' },
      { id: 'mine', value: true },
      { id: 'scope', value: 'all' },
    ]));
    replies['page?offset=0&q=auth&type=info&type=reference&tag=alpha&changed=7d&mine=1&scope=all'] = [{ rows: range(0, 1), hasMore: false }];
    const m = await mountAs('u1');
    expect(fetched).toEqual(['page?offset=0&q=auth&type=info&type=reference&tag=alpha&changed=7d&mine=1&scope=all']);
    const pressed = [...m.target.querySelectorAll('[data-testid^="nodes-type-"]')]
      .filter((b) => b.getAttribute('aria-pressed') === 'true')
      .map((b) => b.getAttribute('data-testid'));
    expect(pressed.sort()).toEqual(['nodes-type-info', 'nodes-type-reference']);
    expect((q(m, 'nodes-mine') as HTMLInputElement).checked).toBe(true);
    expect((q(m, 'nodes-changed') as HTMLSelectElement).value).toBe('7d');
    expect((q(m, 'nodes-scope-select') as HTMLSelectElement).value).toBe('all');
    expect([...m.target.querySelectorAll('[data-testid="nodes-tag-chip"]')].some((c) => (c.textContent ?? '').includes('alpha'))).toBe(true);
  });

  // #2713 item 4: the save direction as one flow — set criteria with the
  // controls, save them as a view, and a fresh mount applies them again.
  it('a view saved from the controls applies again after a reload', async () => {
    replies['page?offset=0'] = [{ rows: range(0, 3), hasMore: false }];
    replies['page?offset=0&type=info'] = [{ rows: range(10, 3), hasMore: false }];
    const m = await mountAs('u1'); // no stored view: the plain first read
    await click(q(m, 'nodes-type-info') as unknown as HTMLButtonElement);
    expect(fetched).toEqual(['page?offset=0', 'page?offset=0&type=info']);
    const prompt = vi.spyOn(window, 'prompt').mockReturnValue('My weekly');
    try {
      await click(btn(m, /^\+ New view$/));
    } finally {
      prompt.mockRestore(); // on failure too — a leaked spy poisons every later test
    }
    expect(text(m)).toContain('My weekly'); // the strip adopted it live
    const records = JSON.parse(window.localStorage.getItem(viewRecordsKey(nodesListKey('u1', MEM))) ?? '[]') as Array<{ name: string; view: { columnFilters: Array<{ id: string; value: unknown }> } }>;
    expect(records).toHaveLength(1);
    expect(records[0].name).toBe('My weekly');
    expect(records[0].view.columnFilters).toContainEqual({ id: 'types', value: ['info'] });
    const before = fetched.length;
    const m2 = await mountAs('u1');
    expect(fetched.slice(before)).toEqual(['page?offset=0&type=info']);
    expect(m2.target.querySelector('[data-testid="nodes-type-info"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(text(m2)).toContain('My weekly');
  });

  // #2713 item 10: the keyed branch resets scroll by remounting; in the views
  // branch the list always stays mounted, so a new search has to land back at
  // the top by itself. jsdom keeps a set scrollTop (no layout clamping), so
  // the number is observable.
  it('a new search in the views branch lands scrolled back at the top', async () => {
    replies['page?offset=0'] = [{ rows: range(0, 60), hasMore: false }];
    replies['page?offset=0&q=zz'] = [{ rows: range(100, 60), hasMore: false }];
    const m = await mountAs('u1');
    const scroller = () => m.target.querySelector('[data-testid="lazy-nodes-browser"] .overflow-auto') as HTMLElement | null;
    expect(scroller()).toBeTruthy();
    scroller()!.scrollTop = 500;
    expect(scroller()!.scrollTop).toBe(500);
    const box = q(m, 'nodes-search') as HTMLInputElement;
    box.value = 'zz'; box.dispatchEvent(new Event('input', { bubbles: true }));
    await wait(PAST_DEBOUNCE); flushSync();
    expect(scroller()).toBeTruthy();
    expect(scroller()!.scrollTop).toBe(0);
  });

  it('ViewTabs\' async init resolving after unmount starts no read; a mounted one does (both directions)', async () => {
    seed('u1', filters([{ id: 'q', value: 'late' }]));
    replies['page?offset=0&q=late'] = [{ rows: range(0, 1), hasMore: false }, { rows: range(0, 1), hasMore: false }];
    replies['page?offset=0'] = [{ rows: range(0, 1), hasMore: false }];
    const rejections = await captureRejections(async () => {
      const m = mountComponent(LazyNodesBrowser as never, { memoryId: MEM, viewerId: 'u1' } as never) as Mounted<Record<string, unknown>>;
      m.unmount(); // before the strip's awaited storage read resumes
      await wait(30);
    });
    expect(rejections).toEqual([]);
    expect(fetched.filter((f) => f.includes('q=late'))).toEqual([]);
    // the mounted direction: the same record applies when the component is alive
    await mountAs('u1');
    expect(fetched.filter((f) => f.includes('q=late'))).toHaveLength(1);
  });

  // #2713 item 9, the floor's own pins. The post-unmount test above cannot pin
  // the floor: its seeded view still resolves for the strip, so oninit fires
  // `true` and `!applied` short-circuits before `alive` is read. To degrade
  // ONLY the strip's init, throw on its records read: the strip mounts deepest,
  // so its init reads the store first; the owner's startWithViews then reads
  // the same key later in the same mount, still sees the seeded view, promises
  // it, and skips the plain first read. readRecords swallows the throw to "no
  // views", the strip's init settles without applying, and the floor is the
  // only reader left. (The whole `localStorage` global has to be stubbed for
  // this — jsdom's Storage is a Proxy that serves its own builtin methods, so
  // an own-property `getItem` patch is silently ignored. The store reads
  // `globalThis.localStorage` dynamically, so the stub reaches both readers.)
  const withStripRecordsReadThrowing = async (run: () => Promise<unknown>) => {
    const real = window.localStorage;
    const recordsKey = viewRecordsKey(nodesListKey('u1', MEM));
    let recordsReads = 0;
    const fake = {
      getItem: (k: string) => {
        if (k === recordsKey && ++recordsReads === 1) throw new Error('storage blip');
        return real.getItem(k);
      },
      setItem: (k: string, v: string) => real.setItem(k, v),
      removeItem: (k: string) => real.removeItem(k),
      clear: () => real.clear(),
      key: (i: number) => real.key(i),
      get length() { return real.length; },
    } as Storage;
    vi.stubGlobal('localStorage', fake);
    try {
      return await captureRejections(async () => { await run(); });
    } finally {
      vi.unstubAllGlobals();
    }
  };

  it('the floor: init settling without a view, after startWithViews promised one, still reads the plain list once', async () => {
    seed('u1', filters([]));
    replies['page?offset=0'] = [{ rows: range(0, 2), hasMore: false }];
    const rejections = await withStripRecordsReadThrowing(() => mountAs('u1'));
    expect(rejections).toEqual([]);
    // exactly one read, the plain one — startWithViews still skipped its own
    expect(fetched).toEqual(['page?offset=0']);
  });

  it('the floor settling after unmount starts no read — its alive guard is the pin', async () => {
    seed('u1', filters([{ id: 'q', value: 'gone' }]));
    replies['page?offset=0'] = [{ rows: range(0, 1), hasMore: false }];
    const rejections = await withStripRecordsReadThrowing(async () => {
      const m = mountComponent(LazyNodesBrowser as never, { memoryId: MEM, viewerId: 'u1' } as never) as Mounted<Record<string, unknown>>;
      m.unmount(); // before either awaited storage read resumes
      await wait(30);
    });
    expect(rejections).toEqual([]);
    // startWithViews is dead (alive), the strip applied nothing (degraded), and
    // the floor's settlement must be dead too — nothing may start a fetch.
    expect(fetched).toEqual([]);
  });
});

describe('regex mode and the scope-aware empty states (#2706 PR 2)', () => {
  useFakeClock();
  const found = (rows: unknown[], hasMore = false) => ({ rows, hasMore });
  const q = (m: Mounted<Record<string, unknown>>, id: string) => m.target.querySelector(`[data-testid="${id}"]`) as HTMLElement;
  const pick = async (el: HTMLSelectElement, value: string) => { el.value = value; el.dispatchEvent(new Event('change', { bubbles: true })); await wait(5); flushSync(); };
  const typeIn = (m: Mounted<Record<string, unknown>>, value: string, enter = false) => {
    const box = q(m, 'nodes-search') as HTMLInputElement;
    box.value = value;
    box.dispatchEvent(new Event('input', { bubbles: true }));
    if (enter) box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  };
  const toggleRegex = async (m: Mounted<Record<string, unknown>>) => { const c = q(m, 'nodes-regex') as HTMLInputElement; c.checked = !c.checked; c.dispatchEvent(new Event('change', { bubbles: true })); await wait(5); flushSync(); };

  it('a regex search runs only on Enter (typing never fires one), carries mode=regex, and the box is capped at 200', async () => {
    replies['page?offset=0'] = [found(range(0, 1))];
    replies['page?offset=0&q=a.b&mode=regex'] = [found([node(7, { name: 'Matched' })])];
    const m = await mount();
    expect((q(m, 'nodes-search') as HTMLInputElement).maxLength).toBe(200);
    await toggleRegex(m);
    typeIn(m, 'a.b');
    await wait(PAST_DEBOUNCE);
    flushSync();
    expect(fetched).toEqual(['page?offset=0']);
    typeIn(m, 'a.b', true);
    await wait(5);
    flushSync();
    expect(fetched.slice(-1)).toEqual(['page?offset=0&q=a.b&mode=regex']);
    expect(text(m)).toContain('Matched');
  });

  it('turning regex off returns to a keyword search of the same text; Best match is not offered for a pattern', async () => {
    replies['page?offset=0'] = [found(range(0, 1))];
    replies['page?offset=0&q=ab&mode=regex'] = [found([node(7)])];
    replies['page?offset=0&q=ab'] = [found([node(8, { name: 'Keyword hit' })])];
    const m = await mount();
    await toggleRegex(m);
    typeIn(m, 'ab', true);
    await wait(5);
    flushSync();
    expect((q(m, 'nodes-sort').querySelector('option[value="relevance"]') as HTMLOptionElement).disabled).toBe(true);
    await toggleRegex(m);
    expect(fetched.slice(-1)).toEqual(['page?offset=0&q=ab']);
    expect(text(m)).toContain('Keyword hit');
  });

  it('an invalid pattern is said once, without the pattern, with no Retry and no "no results"; fixing it searches again', async () => {
    replies['page?offset=0'] = [found(range(0, 1))];
    replies['page?offset=0&q=SECRET%28&mode=regex'] = [{ invalid: true }];
    replies['page?offset=0&q=SECRET&mode=regex'] = [found([node(9, { name: 'Fixed' })])];
    const m = await mount();
    await toggleRegex(m);
    typeIn(m, 'SECRET(', true);
    await wait(5);
    flushSync();
    const alert = m.target.querySelector(REGEX_ALERT);
    expect(alert?.textContent).toMatch(/not a valid pattern/i);
    expect(announcedAlertText(m.target)).not.toContain('SECRET');
    expect(alert?.querySelector('button')).toBeNull();
    expect(text(m)).not.toMatch(/No nodes|No comments|Nothing in this memory/);
    typeIn(m, 'SECRET', true);
    await wait(5);
    flushSync();
    expect(text(m)).toContain('Fixed');
    expect(announcedAlertText(m.target)).toBeNull();
  });

  it('a timed-out regex read is the retryable failure with Retry', async () => {
    replies['page?offset=0'] = [found(range(0, 1))];
    replies['page?offset=0&q=a.b&mode=regex'] = ['fail', found([node(3, { name: 'After retry' })])];
    const m = await mount();
    await toggleRegex(m);
    typeIn(m, 'a.b', true);
    await wait(5);
    flushSync();
    expect(announcedAlertText(m.target)).toContain('Could not load');
    await click(m.target.querySelector('[role="alert"] button') as HTMLButtonElement);
    expect(text(m)).toContain('After retry');
  });

  it('single-flight: a newer regex search aborts the one in flight, and the older answer is never shown', async () => {
    const signals: AbortSignal[] = [];
    const gates: Array<(r: Response) => void> = [];
    vi.stubGlobal('fetch', (url: string, init?: { signal?: AbortSignal }) => {
      fetched.push(key(url));
      if (key(url) === 'page?offset=0') return Promise.resolve(new Response(JSON.stringify(found(range(0, 1))), { status: 200 }));
      signals.push(init!.signal!);
      return new Promise<Response>((resolve) => gates.push(resolve));
    });
    const m = await mount();
    await toggleRegex(m);
    typeIn(m, 'aa', true);
    await wait(5);
    typeIn(m, 'bb', true);
    await wait(5);
    flushSync();
    expect(signals).toHaveLength(2);
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);
    gates[0](new Response(JSON.stringify(found([node(1, { name: 'Stale answer' })])), { status: 200 }));
    gates[1](new Response(JSON.stringify(found([node(2, { name: 'Fresh answer' })])), { status: 200 }));
    await wait(10);
    flushSync();
    expect(text(m)).toContain('Fresh answer');
    expect(text(m)).not.toContain('Stale answer');
    expect(announcedAlertText(m.target)).toBeNull();
  });

  it.each([
    ['comments', 'zebra', /No comments match “zebra”/],
    // #2713 item 8: the widened scope names BOTH kinds it searched, parallel to its siblings.
    ['all', 'zebra', /No nodes or comments in this memory match “zebra”/],
    ['', 'zebra', /No nodes match “zebra”/],
  ])('empty search under scope %j says what was searched', async (scope, term, expected) => {
    const sc = scope ? `&scope=${scope}` : '';
    replies['page?offset=0'] = [found(range(0, 1))];
    replies[`page?offset=0&q=${term}${sc}`] = [found([])];
    replies[`page?offset=0${sc}`] = [found([])];
    const m = await mount();
    if (scope) await pick(q(m, 'nodes-scope-select') as HTMLSelectElement, scope);
    typeIn(m, term, true);
    await wait(5);
    flushSync();
    expect(text(m)).toMatch(expected);
  });

  it.each([
    ['comments', /No comments in this memory match these filters/],
    // #2713 item 8: the widened scope names BOTH kinds it searched, parallel to its siblings.
    ['all', /No nodes or comments in this memory match these filters/],
  ])('an empty %s list with no search says so', async (scope, expected) => {
    replies['page?offset=0'] = [found(range(0, 1))];
    replies[`page?offset=0&scope=${scope}`] = [found([])];
    const m = await mount();
    await pick(q(m, 'nodes-scope-select') as HTMLSelectElement, scope);
    expect(text(m)).toMatch(expected);
  });

  it('an empty regex search says it without echoing the pattern', async () => {
    replies['page?offset=0'] = [found(range(0, 1))];
    replies['page?offset=0&q=SECRET.x&mode=regex'] = [found([])];
    const m = await mount();
    await toggleRegex(m);
    typeIn(m, 'SECRET.x', true);
    await wait(5);
    flushSync();
    expect(text(m)).toMatch(/No nodes in this memory match that pattern/);
    expect(text(m)).not.toContain('SECRET');
  });

  it('scope=all reads content and comment rows together, each as what it is', async () => {
    const comment = { id: 'c1', isTopLevel: true, state: 'OPEN', anchorRevision: 2, deleted: false, author: { kind: 'USER', user: { id: 'u', handle: 'h', name: 'Hana', urn: null }, agent: null, worker: null, app: null }, target: { id: 't', name: 'Target node', nodeType: 'info', revSeq: 3, urn: 'hrn:node:acme.com:m:t' } };
    replies['page?offset=0'] = [found(range(0, 1))];
    replies['page?offset=0&scope=all'] = [found([node(5, { name: 'Plain content' }), node(6, { name: 'c', nodeType: 'comment', comment })])];
    const m = await mount();
    await pick(q(m, 'nodes-scope-select') as HTMLSelectElement, 'all');
    expect(fetched.slice(-1)).toEqual(['page?offset=0&scope=all']);
    expect(text(m)).toContain('Plain content');
    expect(text(m)).toContain('Target node');
  });
});

describe('regex follow-ups (#2711)', () => {
  useFakeClock();
  const found = (rows: unknown[], hasMore = false) => ({ rows, hasMore });
  const q = (m: Mounted<Record<string, unknown>>, id: string) => m.target.querySelector(`[data-testid="${id}"]`) as HTMLElement;
  const pick = async (el: HTMLSelectElement, value: string) => { el.value = value; el.dispatchEvent(new Event('change', { bubbles: true })); await wait(5); flushSync(); };
  const typeIn = (m: Mounted<Record<string, unknown>>, value: string, enter = false) => {
    const box = q(m, 'nodes-search') as HTMLInputElement;
    box.value = value;
    box.dispatchEvent(new Event('input', { bubbles: true }));
    if (enter) box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  };
  const toggleRegex = async (m: Mounted<Record<string, unknown>>) => { const c = q(m, 'nodes-regex') as HTMLInputElement; c.checked = !c.checked; c.dispatchEvent(new Event('change', { bubbles: true })); await wait(5); flushSync(); };
  const submit = async (m: Mounted<Record<string, unknown>>, value: string) => { typeIn(m, value, true); await wait(5); flushSync(); };
  const withRegex = async (m: Mounted<Record<string, unknown>>) => { await toggleRegex(m); };

  it.each([
    ['comments', /No comments in this memory match that pattern/],
    ['all', /Nothing in this memory matches that pattern/],
    ['', /No nodes in this memory match that pattern/],
  ])('an empty regex search under scope %j says what was searched, without the pattern (items 3)', async (scope, expected) => {
    const sc = scope ? `&scope=${scope}` : '';
    replies['page?offset=0'] = [found(range(0, 1))];
    replies[`page?offset=0${sc}`] = [found([])];
    replies[`page?offset=0&q=SECRET.x&mode=regex${sc}`] = [found([])];
    const m = await mount();
    if (scope) await pick(q(m, 'nodes-scope-select') as HTMLSelectElement, scope);
    await withRegex(m);
    await submit(m, 'SECRET.x');
    expect(text(m)).toMatch(expected);
    expect(text(m)).not.toContain('SECRET');
  });

  it.each([
    ['comments', true, /every comment in this memory.*more matches/],
    ['comments', false, /every comment in this memory.*all the matches/],
    ['all', true, /every node and comment in this memory.*more matches/],
    ['all', false, /every node and comment in this memory.*all the matches/],
    ['', true, /every node in this memory.*more matches/],
    ['', false, /every node in this memory.*all the matches/],
  ])('the regex status line under scope %j (more=%s) names the scope and never the pattern (items 2, 4)', async (scope, more, expected) => {
    const sc = scope ? `&scope=${scope}` : '';
    replies['page?offset=0'] = [found(range(0, 1))];
    replies[`page?offset=0${sc}`] = [found(range(0, 1))];
    replies[`page?offset=0&q=SECRET.x&mode=regex${sc}`] = [found(range(0, 2), more)];
    const m = await mount();
    if (scope) await pick(q(m, 'nodes-scope-select') as HTMLSelectElement, scope);
    await withRegex(m);
    await submit(m, 'SECRET.x');
    const line = q(m, 'table-partial').textContent ?? '';
    expect(line).toMatch(expected);
    expect(line).not.toContain('SECRET');
  });

  it('the invalid-pattern alert sits with the search box, above the filters (item 5)', async () => {
    replies['page?offset=0'] = [found(range(0, 1))];
    replies['page?offset=0&q=SECRET%28&mode=regex'] = [{ invalid: true }];
    const m = await mount();
    await withRegex(m);
    await submit(m, 'SECRET(');
    const alert = m.target.querySelector(REGEX_ALERT)!;
    expect(alert.textContent).toMatch(/not a valid pattern/i);
    const filters = q(m, 'nodes-filters');
    expect(alert.compareDocumentPosition(filters) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(q(m, 'nodes-search').compareDocumentPosition(alert) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('the help says the dialect and the one refused construct, and claims nothing the engine does run (item 6, blind P2-1)', async () => {
    replies['page?offset=0'] = [found(range(0, 1))];
    const m = await mount();
    await withRegex(m);
    const help = q(m, 'nodes-regex-help').textContent ?? '';
    expect(help).toMatch(/POSIX/);
    expect(help).toMatch(/not JavaScript/);
    // The one construct the server refuses (hrn:node:hadronmemory.com:specs:cor:api:090:01); PostgreSQL's engine does run \d and lookahead, so the help must not say they fail.
    expect(help).toMatch(/backreferences are refused/);
    expect(help).not.toMatch(/lookahead|\\d/);
  });

  it('the help is tied to the box with aria-describedby, and the alert too while the pattern is refused (item 9)', async () => {
    replies['page?offset=0'] = [found(range(0, 1))];
    replies['page?offset=0&q=a%28&mode=regex'] = [{ invalid: true }];
    replies['page?offset=0&q=a%28'] = [found(range(0, 1))];
    const m = await mount();
    const box = q(m, 'nodes-search');
    expect(box.getAttribute('aria-describedby')).toBeNull();
    await withRegex(m);
    const helpId = q(m, 'nodes-regex-help').id;
    expect(helpId).not.toBe('');
    expect(box.getAttribute('aria-describedby')).toBe(helpId);
    await submit(m, 'a(');
    const alertId = m.target.querySelector(REGEX_ALERT)!.id;
    expect(alertId).not.toBe('');
    expect(box.getAttribute('aria-describedby')?.split(' ')).toEqual([helpId, alertId]);
    expect(box.getAttribute('aria-invalid')).toBe('true');
    await toggleRegex(m);
    expect(box.getAttribute('aria-describedby')).toBeNull();
  });

  // portal#2803: querySelector alone would not notice a generic selector (the regex region is first in DOM order),
  // so this counts the matches while the tag box is refusing something too.
  it('REGEX_ALERT names the pattern alert only, with the tag refusal on screen too', async () => {
    replies['page?offset=0'] = [found(range(0, 1))];
    replies['page?offset=0&q=a%28&mode=regex'] = [{ invalid: true }];
    const m = await mount();
    await withRegex(m);
    await submit(m, 'a(');
    const tag = q(m, 'nodes-tag-input') as HTMLInputElement;
    tag.value = 'bad\u0000tag';
    tag.dispatchEvent(new Event('input', { bubbles: true }));
    tag.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await wait(5);
    flushSync();
    expect(q(m, 'nodes-tag-refused').textContent).toMatch(/cannot contain a tab or other control character/);
    const matches = [...m.target.querySelectorAll(REGEX_ALERT)];
    expect(matches.map((a) => a.getAttribute('data-testid'))).toEqual(['nodes-regex-invalid']);
    expect(matches[0].textContent).toMatch(/not a valid pattern/i);
  });

  it('the alert for a refused pattern is the very next element after the help, with the box ticked (blind P2-2)', async () => {
    replies['page?offset=0'] = [found(range(0, 1))];
    replies['page?offset=0&q=a%28&mode=regex'] = [{ invalid: true }];
    const m = await mount();
    await withRegex(m);
    await submit(m, 'a(');
    expect((q(m, 'nodes-regex') as HTMLInputElement).checked).toBe(true);
    expect(announcedAlertText(m.target)).toMatch(/not a valid pattern/i);
    expect(q(m, 'nodes-regex-help').nextElementSibling?.getAttribute('role')).toBe('alert');
  });

  it('turning regex on over an active keyword search asks again at once with mode=regex (item 10)', async () => {
    replies['page?offset=0'] = [found(range(0, 1))];
    replies['page?offset=0&q=ab'] = [found([node(8)])];
    replies['page?offset=0&q=ab&mode=regex'] = [found([node(7, { name: 'Pattern hit' })])];
    const m = await mount();
    await submit(m, 'ab');
    await toggleRegex(m);
    expect(fetched.slice(-1)).toEqual(['page?offset=0&q=ab&mode=regex']);
    expect(text(m)).toContain('Pattern hit');
  });

  it('toggling regex re-runs the SEARCH SHOWING, not the text typed since: unsubmitted text waits for Enter (item 8, intended)', async () => {
    replies['page?offset=0'] = [found(range(0, 1))];
    replies['page?offset=0&q=ab'] = [found([node(8)])];
    replies['page?offset=0&q=ab&mode=regex'] = [found([node(7)])];
    const m = await mount();
    await submit(m, 'ab');
    typeIn(m, 'abcdef');
    await toggleRegex(m);
    expect(fetched.slice(-1)).toEqual(['page?offset=0&q=ab&mode=regex']);
    expect((q(m, 'nodes-search') as HTMLInputElement).value).toBe('abcdef');
  });

  it('regex with scope, types, tags, changed and paging asks every parameter together, and Load more keeps them (item 11)', async () => {
    replies['page?offset=0'] = [found(range(0, 1))];
    const m = await mount();
    await pick(q(m, 'nodes-scope-select') as HTMLSelectElement, 'all');
    (q(m, 'nodes-type-info') as HTMLButtonElement).click();
    await wait(5);
    await pick(q(m, 'nodes-changed') as HTMLSelectElement, '7d');
    const tag = q(m, 'nodes-tag-input') as HTMLInputElement;
    tag.value = 'x';
    tag.dispatchEvent(new Event('input', { bubbles: true }));
    tag.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await wait(5);
    await withRegex(m);
    const base = fetched.length;
    const url = (offset: number) => fetched.slice(base).find((f) => f.startsWith(`page?offset=${offset}&q=a.b`));
    // answer both pages whatever the parameter order, and read it back
    vi.stubGlobal('fetch', async (u: string) => {
      fetched.push(key(u));
      return new Response(JSON.stringify(key(u).startsWith('page?offset=0') ? found(range(0, 50), true) : found(range(50, 3))), { status: 200 });
    });
    await submit(m, 'a.b');
    const first = new URLSearchParams(url(0)!.split('?')[1]);
    expect(first.get('mode')).toBe('regex');
    expect(first.get('scope')).toBe('all');
    expect(first.getAll('type')).toEqual(['info']);
    expect(first.getAll('tag')).toEqual(['x']);
    expect(first.get('changed')).toBe('7d');
    await click(btn(m, /Load more nodes/));
    const second = new URLSearchParams(url(50)!.split('?')[1]);
    expect([...second.entries()].filter(([k]) => k !== 'offset').sort()).toEqual([...first.entries()].filter(([k]) => k !== 'offset').sort());
    expect(q(m, 'table-partial').textContent).toMatch(/53 loaded/);
  });

  it('Clear empties the regex box and unticks it; the invalid alert clears when regex is turned off (item 12)', async () => {
    replies['page?offset=0'] = [found(range(0, 1)), found(range(0, 1))];
    replies['page?offset=0&q=a%28&mode=regex'] = [{ invalid: true }, { invalid: true }];
    replies['page?offset=0&q=a%28'] = [found(range(0, 1))];
    const m = await mount();
    await withRegex(m);
    await submit(m, 'a(');
    expect(announcedAlertText(m.target)).toMatch(/not a valid pattern/);
    await toggleRegex(m);
    expect(announcedAlertText(m.target)).toBeNull();
    await withRegex(m);
    await submit(m, 'a(');
    expect(announcedAlertText(m.target)).toMatch(/not a valid pattern/);
    await click(q(m, 'nodes-search-clear') as HTMLButtonElement);
    expect((q(m, 'nodes-search') as HTMLInputElement).value).toBe('');
    expect((q(m, 'nodes-regex') as HTMLInputElement).checked).toBe(false);
    expect(q(m, 'nodes-regex-help')).toBeNull();
    expect(announcedAlertText(m.target)).toBeNull();
  });

  it.each(['invalid', 'fail'] as const)('a superseded reply that was %s never flips a newer search (item 13)', async (kind) => {
    const gates: Array<(r: Response) => void> = [];
    vi.stubGlobal('fetch', (u: string) => {
      fetched.push(key(u));
      if (key(u) === 'page?offset=0') return Promise.resolve(new Response(JSON.stringify(found(range(0, 1))), { status: 200 }));
      return new Promise<Response>((resolve) => gates.push(resolve));
    });
    const m = await mount();
    await withRegex(m);
    typeIn(m, 'aa', true);
    await wait(5);
    typeIn(m, 'bb', true);
    await wait(5);
    gates[0](new Response(JSON.stringify(kind === 'invalid' ? { invalid: true } : { failed: true }), { status: 200 }));
    await wait(10);
    flushSync();
    expect(announcedAlertText(m.target)).toBeNull();
    gates[1](new Response(JSON.stringify(found([node(2, { name: 'Fresh answer' })])), { status: 200 }));
    await wait(10);
    flushSync();
    expect(text(m)).toContain('Fresh answer');
    expect(announcedAlertText(m.target)).toBeNull();
  });
});

describe('Nodes tab follow-ups (#2702)', () => {
  useFakeClock();
  const found = (rows: unknown[], hasMore = false) => ({ rows, hasMore });
  const q = (m: Mounted<Record<string, unknown>>, id: string) => m.target.querySelector(`[data-testid="${id}"]`) as HTMLElement;
  const pick = async (el: HTMLSelectElement, value: string) => { el.value = value; el.dispatchEvent(new Event('change', { bubbles: true })); await wait(5); flushSync(); };
  const enter = (el: HTMLElement, init: KeyboardEventInit = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, ...init }));

  // N1: a sort changes the order, it filters nothing and searches nothing.
  it('a sort alone says it sorted the whole memory, never that it searched or filtered it', async () => {
    replies['page?offset=0'] = [found(range(0, 2))];
    replies['page?offset=0&sort=loc'] = [found(range(0, 2), true)];
    const m = await mount();
    await pick(q(m, 'nodes-sort') as HTMLSelectElement, 'loc');
    const line = q(m, 'table-partial').textContent ?? '';
    expect(line).toMatch(/Sorted the whole memory/);
    expect(line).not.toMatch(/Filtered|Searched|Searching/);
  });

  it('a sort alone says it is sorting while the read is in flight', async () => {
    replies['page?offset=0'] = [found(range(0, 2))];
    replies['page?offset=0&sort=loc'] = [new Promise<Response>(() => {}) as never];
    const m = await mount();
    await pick(q(m, 'nodes-sort') as HTMLSelectElement, 'loc');
    const line = q(m, 'table-partial').textContent ?? '';
    expect(line).toMatch(/Sorting the whole memory/);
    expect(line).not.toMatch(/Searching/);
  });

  it('a sort plus a filter still says it filtered', async () => {
    replies['page?offset=0'] = [found(range(0, 2))];
    replies['page?offset=0&type=data&sort=loc'] = [found(range(0, 1))];
    const m = await mount();
    await pick(q(m, 'nodes-sort') as HTMLSelectElement, 'loc');
    await click(q(m, 'nodes-type-data') as HTMLButtonElement);
    expect(q(m, 'table-partial').textContent).toMatch(/Filtered the whole memory/);
  });

  it('a sort alone over an empty memory says there is nothing, with no sort line', async () => {
    replies['page?offset=0'] = [found(range(0, 1))];
    replies['page?offset=0&sort=loc'] = [found([])];
    const m = await mount();
    await pick(q(m, 'nodes-sort') as HTMLSelectElement, 'loc');
    expect(text(m)).toMatch(/No matching or visible nodes/);
    expect(q(m, 'table-partial').textContent).not.toMatch(/Sorted|Sorting|End of the list/);
  });

  it('a sort alone says these are all the rows when there is no more', async () => {
    replies['page?offset=0'] = [found(range(0, 1))];
    replies['page?offset=0&sort=loc'] = [found(range(0, 2), false)];
    const m = await mount();
    await pick(q(m, 'nodes-sort') as HTMLSelectElement, 'loc');
    expect(q(m, 'table-partial').textContent).toMatch(/Sorted the whole memory; these are all the rows/);
  });

  // N2: an empty narrowed answer already says "no match"; "End of the list." beside it contradicts it.
  it('an empty narrowed result shows the no-match line and not "End of the list."', async () => {
    replies['page?offset=0'] = [found(range(0, 2))];
    replies['page?offset=0&type=data'] = [found([])];
    const m = await mount();
    await click(q(m, 'nodes-type-data') as HTMLButtonElement);
    expect(text(m)).toMatch(/No nodes in this memory match these filters/);
    expect(text(m)).not.toMatch(/End of the list/);
  });

  it('the plain list still ends with "End of the list."', async () => {
    replies['page?offset=0'] = [found(range(0, 2))];
    const m = await mount();
    expect(q(m, 'table-partial').textContent).toMatch(/End of the list/);
  });

  // N3: the box and the door refuse the same tags, and the box says so instead of dropping the tag silently.
  it('a refused tag is explained in the box, and the message goes when the next tag is typed', async () => {
    replies['page?offset=0'] = [found(range(0, 1))];
    const m = await mount();
    const input = q(m, 'nodes-tag-input') as HTMLInputElement;
    // The region is mounted from the start (the portal#1627 law) and says nothing while empty.
    expect(q(m, 'nodes-tag-refused')?.textContent).toBe('');
    input.value = 'bad\u0000tag';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    enter(input);
    await wait(5);
    flushSync();
    expect(q(m, 'nodes-tag-refused')?.textContent).toMatch(/cannot contain a tab or other control character/);
    expect(fetched).toEqual(['page?offset=0']);
    input.value = 'good';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await wait(5);
    flushSync();
    expect(q(m, 'nodes-tag-refused')?.textContent).toBe('');
  });

  it('the box and the door share one refusal rule', async () => {
    const { isRefusedTag } = await import('$lib/nodes-tab-views');
    const { parsePageQuery } = await import('$lib/server/nodes-tab-pages');
    // both trim before judging, so the rule is compared on the trimmed value
    for (const tag of ['ok', 'a b', 'bad\u0000', 'in\tside', 'del\u007f', 'x'.repeat(100), 'x'.repeat(101)]) {
      const door = parsePageQuery(new URL(`http://x/page?offset=0&tag=${encodeURIComponent(tag)}`), null) !== null;
      expect(!isRefusedTag(tag), JSON.stringify(tag)).toBe(door);
    }
  });

  // N4: the buttons offer exactly the shared list (the door re-exports the same binding, so equality with it proves nothing).
  it('the type buttons render exactly the shared FILTERABLE_NODE_TYPES', async () => {
    replies['page?offset=0'] = [found(range(0, 1))];
    const m = await mount();
    const { FILTERABLE_NODE_TYPES } = await import('$lib/nodes-tab-views');
    const offered = [...m.target.querySelectorAll('[data-testid^="nodes-type-"]')].map((b) => b.getAttribute('data-testid')!.replace('nodes-type-', ''));
    expect(FILTERABLE_NODE_TYPES.length).toBeGreaterThan(0);
    expect(offered).toEqual([...FILTERABLE_NODE_TYPES]);
  });

  // N6: Enter that confirms an IME composition is not a submit.
  it('Enter while composing (IME) neither searches nor adds a tag', async () => {
    replies['page?offset=0'] = [found(range(0, 1))];
    const m = await mount();
    const box = q(m, 'nodes-search') as HTMLInputElement;
    box.value = 'にほん';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    enter(box, { isComposing: true });
    const tag = q(m, 'nodes-tag-input') as HTMLInputElement;
    tag.value = 'タグ';
    tag.dispatchEvent(new Event('input', { bubbles: true }));
    enter(tag, { isComposing: true });
    await wait(5);
    flushSync();
    expect(fetched).toEqual(['page?offset=0']);
    expect(m.target.querySelectorAll('[data-testid="nodes-tag-chip"]')).toHaveLength(0);
    // Safari confirms a composition with an Enter whose isComposing is already false and keyCode is 229
    enter(box, { keyCode: 229 });
    enter(tag, { keyCode: 229 });
    await wait(5);
    flushSync();
    expect(fetched).toEqual(['page?offset=0']);
    expect(m.target.querySelectorAll('[data-testid="nodes-tag-chip"]')).toHaveLength(0);
    enter(box);
    await wait(5);
    flushSync();
    expect(fetched.slice(-1)).toEqual([expect.stringContaining('q=')]);
  });

  // item 3, ruled by the project manager: Clear stays in the search row and resets every filter.
  it('Clear resets types, tags, changed, mine and sort in one step (the search text and the regex box are pinned by the Clear tests above)', async () => {
    replies['page?offset=0'] = [found(range(0, 2)), found(range(0, 2))];
    replies['page?offset=0&type=data'] = [found(range(0, 1))];
    replies['page?offset=0&type=data&tag=t1'] = [found(range(0, 1))];
    replies['page?offset=0&type=data&tag=t1&changed=7d'] = [found(range(0, 1))];
    replies['page?offset=0&type=data&tag=t1&changed=7d&mine=1'] = [found(range(0, 1))];
    replies['page?offset=0&type=data&tag=t1&changed=7d&mine=1&sort=loc'] = [found(range(0, 1))];
    const m = await mount();
    await click(q(m, 'nodes-type-data') as HTMLButtonElement);
    const tag = q(m, 'nodes-tag-input') as HTMLInputElement;
    tag.value = 't1';
    tag.dispatchEvent(new Event('input', { bubbles: true }));
    enter(tag);
    await wait(5);
    flushSync();
    await pick(q(m, 'nodes-changed') as HTMLSelectElement, '7d');
    await click(q(m, 'nodes-mine') as HTMLButtonElement);
    await pick(q(m, 'nodes-sort') as HTMLSelectElement, 'loc');
    await click(q(m, 'nodes-search-clear') as HTMLButtonElement);
    expect(fetched.slice(-1)).toEqual(['page?offset=0']);
    expect(q(m, 'nodes-type-data').getAttribute('aria-pressed')).toBe('false');
    expect(m.target.querySelectorAll('[data-testid="nodes-tag-chip"]')).toHaveLength(0);
    expect((q(m, 'nodes-changed') as HTMLSelectElement).value).toBe('');
    expect((q(m, 'nodes-sort') as HTMLSelectElement).value).toBe('');
    expect((q(m, 'nodes-mine') as HTMLInputElement).checked).toBe(false);
    expect(q(m, 'nodes-search-clear')).toBeNull();
  });

  // readPage's abort handling, pinned directly: a fetch that rejects when its signal aborts.
  it('a search replaced while in flight aborts the old read; the abort is neither an error nor a failed state', async () => {
    const signals: AbortSignal[] = [];
    vi.stubGlobal('fetch', (url: string, init?: { signal?: AbortSignal }) => {
      fetched.push(key(url));
      if (key(url) === 'page?offset=0') return Promise.resolve(new Response(JSON.stringify(found(range(0, 1))), { status: 200 }));
      const signal = init!.signal!;
      signals.push(signal);
      return new Promise<Response>((resolve, reject) => {
        if (key(url).includes('q=slow')) signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        else resolve(new Response(JSON.stringify(found([node(9, { name: 'Fast hit' })])), { status: 200 }));
      });
    });
    const rejections = await captureRejections(async () => {
      const m = await mount();
      const box = q(m, 'nodes-search') as HTMLInputElement;
      box.value = 'slow';
      box.dispatchEvent(new Event('input', { bubbles: true }));
      enter(box);
      await wait(5);
      box.value = 'fast';
      box.dispatchEvent(new Event('input', { bubbles: true }));
      enter(box);
      await wait(5);
      flushSync();
      expect(signals[0].aborted).toBe(true);
      expect(text(m)).toContain('Fast hit');
      expect(text(m)).not.toMatch(/Could not load this page/);
    });
    expect(rejections).toEqual([]);
  });
});

describe('Nodes tab follow-ups (#2763)', () => {
  useFakeClock();
  const found = (rows: unknown[], hasMore = false) => ({ rows, hasMore });
  const q = (m: Mounted<Record<string, unknown>>, id: string) => m.target.querySelector(`[data-testid="${id}"]`) as HTMLElement;
  const pick = async (el: HTMLSelectElement, value: string) => { el.value = value; el.dispatchEvent(new Event('change', { bubbles: true })); await wait(5); flushSync(); };
  const enter = (el: HTMLElement, init: KeyboardEventInit = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, ...init }));
  // An IME session's input events carry isComposing; the composition ends with compositionend. Chrome's
  // final input still says isComposing; Safari's comes after compositionend and does not. Each has a pin.
  const composeInput = (el: HTMLInputElement, composing: boolean) =>
    el.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: composing }));
  const endComposition = (el: HTMLInputElement) => el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
  const toggleRegex = async (m: Mounted<Record<string, unknown>>) => { const c = q(m, 'nodes-regex') as HTMLInputElement; c.checked = !c.checked; c.dispatchEvent(new Event('change', { bubbles: true })); await wait(5); flushSync(); };

  // Item 1: the two sort-only statuses the #2702 block left unpinned.
  it('a sort alone whose read fails says it failed, and never that it sorted, filtered or found nothing', async () => {
    replies['page?offset=0'] = [found(range(0, 2))];
    replies['page?offset=0&sort=loc'] = ['fail'];
    const m = await mount();
    await pick(q(m, 'nodes-sort') as HTMLSelectElement, 'loc');
    expect(announcedAlertText(m.target)).toMatch(/Could not load this page/);
    // The channel is reachable: the #2702 pins above match "Sorted the whole memory" on this same line.
    expect(q(m, 'table-partial').textContent).not.toMatch(/Sorted|Sorting|Filtered|Searched|Searching/);
    expect(text(m)).not.toMatch(/No matching or visible nodes/);
  });

  it.each(['comments', 'all'] as const)('a sort plus the %s scope still says it filtered, never that it sorted', async (scope) => {
    replies['page?offset=0'] = [found(range(0, 2))];
    replies[`page?offset=0&scope=${scope}&sort=loc`] = [found(range(0, 1))];
    const m = await mount();
    await pick(q(m, 'nodes-sort') as HTMLSelectElement, 'loc');
    await pick(q(m, 'nodes-scope-select') as HTMLSelectElement, scope);
    const line = q(m, 'table-partial').textContent ?? '';
    expect(line).toMatch(/Filtered the whole memory/);
    expect(line).not.toMatch(/Sorted the whole memory|Searched the whole memory|Searching/);
  });

  // Item 3: the debounce ignores composition input, as the Enter guard already did.
  it('input events during an IME composition schedule no read; ending the composition does', async () => {
    replies['page?offset=0'] = [found(range(0, 1))];
    replies['page?offset=0&q=n%E3%81%82'] = [found(range(0, 1))];
    const m = await mount();
    const box = q(m, 'nodes-search') as HTMLInputElement;
    // A keystroke BEFORE the composition schedules a read; the composition must cancel it,
    // or the timer fires mid-composition on half-composed text.
    box.value = 'n';
    composeInput(box, false);
    box.value = 'nあ';
    composeInput(box, true);
    await wait(PAST_DEBOUNCE);
    expect(fetched).toEqual(['page?offset=0']);
    // Chrome's shape: every input of the session said isComposing, so compositionend is what ends it.
    endComposition(box);
    await wait(PAST_DEBOUNCE);
    expect(fetched.slice(-1)).toEqual(['page?offset=0&q=n%E3%81%82']);
  });

  it('Safari\'s shape, a plain input after compositionend, still makes exactly one read', async () => {
    replies['page?offset=0'] = [found(range(0, 1))];
    replies['page?offset=0&q=n%E3%81%82'] = [found(range(0, 1))];
    const m = await mount();
    const box = q(m, 'nodes-search') as HTMLInputElement;
    box.value = 'nあ';
    composeInput(box, true);
    endComposition(box);
    // Later than compositionend but inside the debounce, so the two schedules must collapse into one.
    await wait(SEARCH_DEBOUNCE_MS - 100);
    composeInput(box, false);
    await wait(SEARCH_DEBOUNCE_MS - 100);
    expect(fetched).toEqual(['page?offset=0']);
    await wait(PAST_DEBOUNCE);
    expect(fetched).toEqual(['page?offset=0', 'page?offset=0&q=n%E3%81%82']);
  });

  it('a composition that ends in regex mode schedules nothing: the pattern still waits for Enter', async () => {
    replies['page?offset=0'] = [found(range(0, 1))];
    const m = await mount();
    await toggleRegex(m);
    const box = q(m, 'nodes-search') as HTMLInputElement;
    box.value = 'a.b';
    composeInput(box, true);
    endComposition(box);
    await wait(PAST_DEBOUNCE);
    expect(fetched).toEqual(['page?offset=0']);
  });

  // Item 2, the half that does not wait on the draft ruling: a duplicate must not vanish silently,
  // and whatever the box refuses is tied to the input it refused.
  it('a duplicate tag shows a message instead of vanishing, and the message clears on the next input', async () => {
    replies['page?offset=0'] = [found(range(0, 1)), found(range(0, 1))];
    replies['page?offset=0&tag=x'] = [found(range(0, 1))];
    const m = await mount();
    const input = q(m, 'nodes-tag-input') as HTMLInputElement;
    expect(q(m, 'nodes-tag-duplicate')?.textContent).toBe('');
    input.value = 'x';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    enter(input);
    await wait(5);
    flushSync();
    expect(m.target.querySelectorAll('[data-testid="nodes-tag-chip"]')).toHaveLength(1);
    input.value = 'x';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    enter(input);
    await wait(5);
    flushSync();
    expect(q(m, 'nodes-tag-duplicate')?.textContent).toMatch(/already applied/);
    expect(m.target.querySelectorAll('[data-testid="nodes-tag-chip"]')).toHaveLength(1);
    // Removing the chip retires the message: the tag is no longer applied, so the box stops saying it is.
    await click(m.target.querySelector('[data-testid="nodes-tag-chip"] button') as HTMLButtonElement);
    await wait(5);
    flushSync();
    expect(m.target.querySelectorAll('[data-testid="nodes-tag-chip"]')).toHaveLength(0);
    expect(q(m, 'nodes-tag-duplicate')?.textContent).toBe('');
    expect(input.getAttribute('aria-invalid')).toBeNull();
    input.value = 'y';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await wait(5);
    flushSync();
    expect(q(m, 'nodes-tag-duplicate')?.textContent).toBe('');
  });

  it('the tag input carries aria-invalid and aria-describedby while a message shows, and neither otherwise', async () => {
    replies['page?offset=0'] = [found(range(0, 1))];
    replies['page?offset=0&tag=x'] = [found(range(0, 1))];
    const m = await mount();
    const input = q(m, 'nodes-tag-input') as HTMLInputElement;
    expect(input.getAttribute('aria-invalid')).toBeNull();
    expect(input.getAttribute('aria-describedby')).toBeNull();
    input.value = 'bad\u0000tag';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    enter(input);
    await wait(5);
    flushSync();
    const refusedId = q(m, 'nodes-tag-refused')?.id ?? '';
    expect(refusedId).not.toBe('');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe(refusedId);
    input.value = 'x';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    enter(input);
    await wait(5);
    flushSync();
    expect(q(m, 'nodes-tag-refused')?.textContent).toBe('');
    input.value = 'x';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    enter(input);
    await wait(5);
    flushSync();
    const duplicateId = q(m, 'nodes-tag-duplicate')?.id ?? '';
    expect(duplicateId).not.toBe('');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe(duplicateId);
    input.value = 'y';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await wait(5);
    flushSync();
    expect(input.getAttribute('aria-invalid')).toBeNull();
    expect(input.getAttribute('aria-describedby')).toBeNull();
  });

  // portal#2781: the tag box's duplicate and refusal state.
  const addTag = async (m: Mounted<Record<string, unknown>>, value: string) => {
    const input = q(m, 'nodes-tag-input') as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    enter(input);
    await wait(5);
    flushSync();
  };
  const chips = (m: Mounted<Record<string, unknown>>) =>
    [...m.target.querySelectorAll('[data-testid="nodes-tag-chip"]')].map((c) => c.textContent?.replace('×', '').trim());
  const tagPage = (tags: string[]) => `page?offset=0&${tags.map((tag) => `tag=${tag}`).join('&')}`;
  const duplicateSays = (m: Mounted<Record<string, unknown>>) => q(m, 'nodes-tag-duplicate').textContent;

  it('a duplicate typed with surrounding whitespace is the same tag', async () => {
    replies['page?offset=0'] = [found(range(0, 1))];
    replies[tagPage(['x'])] = [found(range(0, 1))];
    const m = await mount();
    await addTag(m, 'x');
    await addTag(m, '  x  ');
    expect(duplicateSays(m)).toMatch(/already applied/);
    expect(chips(m)).toEqual(['x']);
    expect(fetched).toEqual(['page?offset=0', tagPage(['x'])]);
  });

  it('tags are case sensitive: another case is a new tag, not a duplicate', async () => {
    replies['page?offset=0'] = [found(range(0, 1))];
    replies[tagPage(['x'])] = [found(range(0, 1))];
    replies[tagPage(['x', 'X'])] = [found(range(0, 1))];
    const m = await mount();
    await addTag(m, 'x');
    await addTag(m, 'X');
    expect(duplicateSays(m)).toBe('');
    expect(chips(m)).toEqual(['x', 'X']);
    expect(fetched.slice(-1)).toEqual([tagPage(['x', 'X'])]);
  });

  it('at the tag limit a duplicate is still said to be a duplicate', async () => {
    const tags = Array.from({ length: FILTER_MAX }, (_, i) => `t${i}`);
    replies['page?offset=0'] = [found(range(0, 1))];
    for (let i = 1; i <= FILTER_MAX; i++) replies[tagPage(tags.slice(0, i))] = [found(range(0, 1))];
    const m = await mount();
    for (const tag of tags) await addTag(m, tag);
    expect(chips(m)).toHaveLength(FILTER_MAX);
    const reads = fetched.length;
    await addTag(m, 't0');
    expect(duplicateSays(m)).toMatch(/already applied/);
    expect(chips(m)).toHaveLength(FILTER_MAX);
    expect(fetched).toHaveLength(reads);
  });

  it.each([
    ['duplicate', 'x', 'nodes-tag-duplicate', /already applied/],
    ['refusal', 'bad\u0000tag', 'nodes-tag-refused', /cannot contain a tab or other control character/],
  ] as const)('Clear retires the tag %s message', async (_kind, second, testid, message) => {
    replies['page?offset=0'] = [found(range(0, 1)), found(range(0, 1))];
    replies[tagPage(['x'])] = [found(range(0, 1))];
    const m = await mount();
    await addTag(m, 'x');
    await addTag(m, second);
    expect(q(m, testid).textContent).toMatch(message);
    await click(q(m, 'nodes-search-clear') as HTMLButtonElement);
    expect(q(m, testid).textContent).toBe('');
    expect(q(m, 'nodes-tag-input').getAttribute('aria-invalid')).toBeNull();
    expect(q(m, 'nodes-tag-input').getAttribute('aria-describedby')).toBeNull();
  });

  it('removing a chip retires the refusal message too', async () => {
    replies['page?offset=0'] = [found(range(0, 1)), found(range(0, 1))];
    replies[tagPage(['x'])] = [found(range(0, 1))];
    const m = await mount();
    await addTag(m, 'x');
    await addTag(m, 'bad\u0000tag');
    expect(q(m, 'nodes-tag-refused').textContent).toMatch(/cannot contain a tab or other control character/);
    await click(m.target.querySelector('[data-testid="nodes-tag-chip"] button') as HTMLButtonElement);
    expect(q(m, 'nodes-tag-refused').textContent).toBe('');
    expect(q(m, 'nodes-tag-input').getAttribute('aria-invalid')).toBeNull();
  });

  // portal#2763 item 2, ruled "keep": a tag the box does not take stays typed, beside the reason.
  const draft = (m: Mounted<Record<string, unknown>>) => (q(m, 'nodes-tag-input') as HTMLInputElement).value;

  it.each([
    ['a control character', 'bad\u0009tag'],
    ['too long', 'a'.repeat(TAG_MAX + 1)],
  ])('a tag refused for %s stays in the box, and a second Enter changes nothing', async (_why, refused) => {
    replies['page?offset=0'] = [found(range(0, 1))];
    const m = await mount();
    await addTag(m, refused);
    for (let attempt = 0; attempt < 2; attempt++) {
      expect(draft(m)).toBe(refused);
      expect(q(m, 'nodes-tag-refused').textContent).toMatch(/cannot contain a tab or other control character/);
      expect(q(m, 'nodes-tag-input').getAttribute('aria-invalid')).toBe('true');
      enter(q(m, 'nodes-tag-input') as HTMLInputElement);
      await wait(5);
      flushSync();
    }
    expect(chips(m)).toEqual([]);
    expect(fetched).toEqual(['page?offset=0']);
  });

  it('a duplicate stays in the box as typed, and the Add button keeps it too', async () => {
    replies['page?offset=0'] = [found(range(0, 1))];
    replies[tagPage(['x'])] = [found(range(0, 1))];
    const m = await mount();
    await addTag(m, 'x');
    await addTag(m, '  x  ');
    expect(draft(m)).toBe('  x  ');
    await click(q(m, 'nodes-tag-add') as HTMLButtonElement);
    expect(draft(m)).toBe('  x  ');
    expect(duplicateSays(m)).toMatch(/already applied/);
    expect(chips(m)).toEqual(['x']);
  });

  it('at the tag limit a new tag stays in the box, and can be added once a chip is removed', async () => {
    const tags = Array.from({ length: FILTER_MAX }, (_, i) => `t${i}`);
    replies['page?offset=0'] = [found(range(0, 1))];
    for (let i = 1; i <= FILTER_MAX; i++) replies[tagPage(tags.slice(0, i))] = [found(range(0, 1))];
    replies[tagPage(tags.slice(1))] = [found(range(0, 1))];
    replies[tagPage([...tags.slice(1), 'extra'])] = [found(range(0, 1))];
    const m = await mount();
    for (const tag of tags) await addTag(m, tag);
    await addTag(m, 'extra');
    expect(draft(m)).toBe('extra');
    expect(q(m, 'nodes-tag-limit')).toBeTruthy();
    await click(m.target.querySelector('[aria-label="Remove tag t0"]') as HTMLButtonElement);
    expect(draft(m)).toBe('extra');
    await click(q(m, 'nodes-tag-add') as HTMLButtonElement);
    expect(chips(m)).toEqual([...tags.slice(1), 'extra']);
    expect(draft(m)).toBe('');
  });

  it('an accepted tag leaves the box empty, including one fixed after a refusal', async () => {
    replies['page?offset=0'] = [found(range(0, 1))];
    replies[tagPage(['good'])] = [found(range(0, 1))];
    const m = await mount();
    await addTag(m, 'bad\u0009tag');
    await addTag(m, 'good');
    expect(chips(m)).toEqual(['good']);
    expect(draft(m)).toBe('');
    expect(q(m, 'nodes-tag-input').getAttribute('aria-invalid')).toBeNull();
  });

  // portal#2820 (blind P3 5 on #2810): the old single case here set up a duplicate under a
  // "refused" title. Each kind of untaken draft now has its own case.
  it.each([
    ['a duplicate', 'x'],
    ['a refused', 'bad\u0000tag'],
  ])('Clear empties %s draft', async (_kind, second) => {
    replies['page?offset=0'] = [found(range(0, 1)), found(range(0, 1))];
    replies[tagPage(['x'])] = [found(range(0, 1))];
    const m = await mount();
    await addTag(m, 'x');
    await addTag(m, second);
    expect(draft(m)).toBe(second);
    await click(q(m, 'nodes-search-clear') as HTMLButtonElement);
    expect(draft(m)).toBe('');
  });

  // portal#2820: a new tag tried at the limit gets a visible reason, announced and tied to the input,
  // through an always-mounted region like the refusal and duplicate reasons (the portal#1627 law).
  const limitSays = (m: Mounted<Record<string, unknown>>) => q(m, 'nodes-tag-over-limit')?.textContent;
  const atLimit = async () => {
    const tags = Array.from({ length: FILTER_MAX }, (_, i) => `t${i}`);
    replies['page?offset=0'] = [found(range(0, 1)), found(range(0, 1))];
    for (let i = 1; i <= FILTER_MAX; i++) replies[tagPage(tags.slice(0, i))] = [found(range(0, 1))];
    replies[tagPage(tags.slice(1))] = [found(range(0, 1))];
    const m = await mount();
    for (const tag of tags) await addTag(m, tag);
    expect(chips(m)).toHaveLength(FILTER_MAX);
    return m;
  };

  it('the limit region is mounted and empty before any attempt, even at the limit', async () => {
    const m = await atLimit();
    expect(q(m, 'nodes-tag-over-limit')).toBeTruthy();
    expect(q(m, 'nodes-tag-over-limit').getAttribute('role')).toBe('alert');
    expect(limitSays(m)).toBe('');
    expect(q(m, 'nodes-tag-input').getAttribute('aria-invalid')).toBeNull();
  });

  it.each([
    ['Enter', async (m: Mounted<Record<string, unknown>>) => addTag(m, 'extra')],
    ['Add', async (m: Mounted<Record<string, unknown>>) => {
      const input = q(m, 'nodes-tag-input') as HTMLInputElement;
      input.value = 'extra';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      flushSync();
      await click(q(m, 'nodes-tag-add') as HTMLButtonElement);
    }],
  ] as const)('a new tag tried at the limit with %s says why, tied to the input', async (_how, attempt) => {
    const m = await atLimit();
    const reads = fetched.length;
    await attempt(m);
    expect(limitSays(m)).toMatch(new RegExp(`at most ${FILTER_MAX} tags`));
    const input = q(m, 'nodes-tag-input');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe(q(m, 'nodes-tag-over-limit').id);
    expect(q(m, 'nodes-tag-over-limit').id).not.toBe('');
    expect(duplicateSays(m)).toBe('');
    expect(q(m, 'nodes-tag-refused').textContent).toBe('');
    expect(chips(m)).toHaveLength(FILTER_MAX);
    expect(fetched).toHaveLength(reads);
  });

  it('an empty Enter at the limit says nothing', async () => {
    const m = await atLimit();
    enter(q(m, 'nodes-tag-input') as HTMLInputElement);
    await wait(5);
    flushSync();
    expect(limitSays(m)).toBe('');
    expect(q(m, 'nodes-tag-input').getAttribute('aria-invalid')).toBeNull();
  });

  it('a refusal at the limit names the refusal, not the limit', async () => {
    const m = await atLimit();
    await addTag(m, 'bad\u0000tag');
    expect(q(m, 'nodes-tag-refused').textContent).toMatch(/cannot contain a tab or other control character/);
    expect(limitSays(m)).toBe('');
    expect(q(m, 'nodes-tag-input').getAttribute('aria-describedby')).toBe(q(m, 'nodes-tag-refused').id);
  });

  it('a duplicate at the limit names the duplicate, not the limit', async () => {
    const m = await atLimit();
    await addTag(m, 't0');
    expect(duplicateSays(m)).toMatch(/already applied/);
    expect(limitSays(m)).toBe('');
    expect(q(m, 'nodes-tag-input').getAttribute('aria-describedby')).toBe(q(m, 'nodes-tag-duplicate').id);
  });

  it.each([
    ['the next input', async (m: Mounted<Record<string, unknown>>) => {
      const input = q(m, 'nodes-tag-input') as HTMLInputElement;
      input.value = 'extra2';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      flushSync();
    }],
    ['removing a chip', async (m: Mounted<Record<string, unknown>>) => {
      await click(m.target.querySelector('[aria-label="Remove tag t0"]') as HTMLButtonElement);
    }],
    ['Clear', async (m: Mounted<Record<string, unknown>>) => {
      await click(q(m, 'nodes-search-clear') as HTMLButtonElement);
    }],
  ] as const)('the limit reason goes on %s', async (_what, act) => {
    const m = await atLimit();
    await addTag(m, 'extra');
    expect(limitSays(m)).toMatch(/at most/);
    await act(m);
    expect(limitSays(m)).toBe('');
    expect(q(m, 'nodes-tag-input').getAttribute('aria-invalid')).toBeNull();
    expect(q(m, 'nodes-tag-input').getAttribute('aria-describedby')).toBeNull();
  });
});
