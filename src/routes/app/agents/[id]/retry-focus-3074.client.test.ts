/**
 * portal#3074: the four Retry buttons on the Agent page keep focus. The activated button stays mounted with
 * aria-disabled="true" while its read runs (a second activation does nothing), keeps focus when the read fails, and on
 * success focus moves to the first item the read added, else to the surface's status region. The conversation and partial
 * body errors take the same bordered amber box as the other load errors.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import Page from './+page.svelte';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { pageData } from './page-fixture';

// The Nodes tab mounts the node browser, whose graph (vis-network) needs a canvas jsdom lacks; its async setup would reject after teardown.
vi.mock('$lib/components/TopicGraph.svelte', async () => ({ default: (await import('$lib/test/TopicGraphStub.svelte')).default }));

const mounted: Array<Mounted<Record<string, unknown>>> = [];
const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  vi.unstubAllGlobals();
});

const memory = { id: 'mem-1', urn: 'hrn:mem:x:one', name: 'One', organizationId: null, visibility: 'PRIVATE' };
const sysMemory = { id: 'mem-sys', urn: 'hrn:mem:x:sys', name: 'Sys', organizationId: null, visibility: 'PRIVATE' };
const slim = (n: number) => ({ id: `node-${n}`, memoryId: 'mem-1', memory, loc: `docs:n${n}`, name: `Node ${n}`, tags: [], seq: n, nodeType: 'note', description: null, isRunnable: false, outgoingEdges: [] });
const row = (id: string, loc: string, name: string) => ({ id, memoryId: 'mem-sys', loc, name, nodeType: 'note', description: null });
const LIST = [row('c1', 'conversations:setup', 'Setup'), row('p1', 'prompts:partials:tone', 'Tone')];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
// A Response body resolves over macrotasks, so microtask ticks alone end before the continuation under test has run.
const settle = async () => { for (let i = 0; i < 4; i++) { await tick(); await new Promise((r) => setTimeout(r, 5)); } };

/** The first read that matches `isRetried` fails; every later one waits on a gate the test releases. */
let gates: Array<(r: Response) => void> = [];
let retriedCalls = 0;
function route(isRetried: (u: URL) => boolean) {
  gates = [];
  retriedCalls = 0;
  fetchMock.mockImplementation((u: string) => {
    const url = new URL(String(u), 'http://x');
    if (isRetried(url)) {
      retriedCalls++;
      if (retriedCalls === 1) return Promise.resolve(json({ error: 'x' }, 502));
      return new Promise<Response>((r) => gates.push(r));
    }
    if (url.searchParams.get('scope') === 'system') return Promise.resolve(json({ nodes: LIST, nextCursor: null }));
    return Promise.resolve(json({ nodes: [], nextCursor: null }));
  });
}

async function mountAgent(override: Record<string, unknown> = {}) {
  const data = await pageData('a', { mentionOnly: false }, { systemMemoryId: 'mem-sys', memoryItems: [{ id: 'mi', role: 'write', memory }, { id: 'ms', role: 'write', memory: sysMemory }], ...override });
  const m = mountComponent(Page as never, reactiveProps<Record<string, unknown>>({ data, form: null }) as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await tick();
  return m;
}
const click = (root: HTMLElement, label: string) => { [...root.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith(label))?.click(); flushSync(); };
const cellNamed = (root: HTMLElement, text: string) => [...root.querySelectorAll<HTMLElement>('tr, [role="row"], button, a')].find((e) => e.textContent?.includes(text));
const retry = (root: HTMLElement) => [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Retry') as HTMLButtonElement | undefined;
const byId = (root: HTMLElement, id: string) => root.querySelector<HTMLElement>(`[data-testid="${id}"]`);

type Surface = {
  name: string;
  isRetried: (u: URL) => boolean;
  open: () => Promise<HTMLElement>;
  ok: Response;
  /** Where focus goes after a read that adds something. */
  target: (root: HTMLElement) => Element | null;
  /** A read that succeeds and adds nothing, and the status region focus falls back to. */
  empty?: { response: Response; region: string };
};

const surfaces: Surface[] = [
  {
    name: 'Nodes tab',
    isRetried: (u) => u.searchParams.get('scope') === 'nodes',
    open: async () => { const m = await mountAgent(); click(m.target, 'Nodes'); await settle(); return m.target; },
    ok: json({ nodes: [slim(1), slim(2)], total: 2, nextCursor: null }),
    target: (root) => root.querySelector('a.node-link'),
    empty: { response: json({ nodes: [], total: 0, nextCursor: null }), region: 'agent-nodes-status' },
  },
  {
    name: 'Chatbot Control sub-tab list',
    isRetried: (u) => u.searchParams.get('scope') === 'system',
    open: async () => { const m = await mountAgent(); click(m.target, 'Chatbot Control'); await settle(); return m.target; },
    ok: json({ nodes: LIST, nextCursor: null }),
    // The first conversation row the read added, not the Overview tab that was there before it.
    target: (root) => [...root.querySelectorAll('[data-testid="agent-chatbot-overview"] tbody tr')].find((tr) => tr.textContent?.includes('Setup')) ?? null,
    empty: { response: json({ nodes: [], nextCursor: null }), region: 'agent-system-nodes-status' },
  },
  {
    name: 'conversation body',
    isRetried: (u) => u.searchParams.get('scope') === 'node',
    open: async () => {
      const m = await mountAgent(); click(m.target, 'Chatbot Control'); await settle();
      cellNamed(m.target, 'Setup')!.click(); flushSync(); await settle();
      return m.target;
    },
    ok: json({ node: { id: 'c1', loc: 'conversations:setup', data: { goalDescriptions: ['Learn the name'] }, content: null } }),
    target: (root) => [...root.querySelectorAll('li')].find((li) => li.textContent?.includes('Learn the name')) ?? null,
    empty: { response: json({ node: { id: 'c1', loc: 'conversations:setup', data: {}, content: null } }), region: 'agent-conversation-body-status' },
  },
  {
    name: 'partial body',
    isRetried: (u) => u.searchParams.get('scope') === 'node',
    open: async () => {
      const m = await mountAgent(); click(m.target, 'Chatbot Control'); await settle();
      cellNamed(m.target, 'Tone')!.click(); flushSync(); await settle();
      return m.target;
    },
    ok: json({ node: { id: 'p1', loc: 'prompts:partials:tone', data: null, content: 'Be warm.' } }),
    target: (root) => byId(root, 'agent-partial-content'),
    empty: { response: json({ node: { id: 'p1', loc: 'prompts:partials:tone', data: null, content: null } }), region: 'agent-partial-body-status' },
  },
];

describe.each(surfaces)('Retry keeps focus: $name (#3074)', (s) => {
  it('stays mounted, focused and aria-disabled while the read runs, and a second activation reads nothing', async () => {
    route(s.isRetried);
    const root = await s.open();
    const button = retry(root)!;
    expect(button).toBeTruthy();
    button.focus();
    button.click();
    await settle();
    expect(gates).toHaveLength(1);
    expect(button.isConnected).toBe(true);
    expect(document.activeElement).toBe(button);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.hasAttribute('disabled')).toBe(false);
    button.click();
    await settle();
    expect(retriedCalls).toBe(2);
    expect(gates).toHaveLength(1);
  });

  it('keeps focus on the button when the read fails', async () => {
    route(s.isRetried);
    const root = await s.open();
    retry(root)!.focus();
    retry(root)!.click();
    await settle();
    gates[0](json({ error: 'x' }, 502));
    await settle();
    const again = retry(root)!;
    expect(again).toBeTruthy();
    expect(document.activeElement).toBe(again);
    expect(again.getAttribute('aria-disabled')).not.toBe('true');
  });

  it('moves focus to the first item the read added', async () => {
    route(s.isRetried);
    const root = await s.open();
    retry(root)!.focus();
    retry(root)!.click();
    await settle();
    gates[0](s.ok.clone());
    await settle();
    const target = s.target(root);
    expect(target).not.toBeNull();
    expect(document.activeElement).toBe(target);
  });

  it('does not take focus the reader moved elsewhere while the read ran', async () => {
    route(s.isRetried);
    const root = await s.open();
    const other = document.createElement('button');
    document.body.append(other);
    retry(root)!.focus();
    retry(root)!.click();
    await settle();
    other.focus();
    gates[0](s.ok.clone());
    await settle();
    expect(document.activeElement).toBe(other);
    other.remove();
  });

  if (s.empty) {
    it('falls back to the status region when the read adds nothing', async () => {
      route(s.isRetried);
      const root = await s.open();
      retry(root)!.focus();
      retry(root)!.click();
      await settle();
      gates[0](s.empty!.response.clone());
      await settle();
      const region = byId(root, s.empty!.region)!;
      expect(region.getAttribute('tabindex')).toBe('-1');
      expect(document.activeElement).toBe(region);
    });
  }
});

describe('one error treatment: the bordered amber box (#3074)', () => {
  const BOX = ['rounded-lg', 'border', 'border-amber-300', 'bg-amber-50', 'px-3', 'py-2', 'text-sm', 'text-amber-800', 'dark:border-amber-800', 'dark:bg-amber-950', 'dark:text-amber-200'];
  for (const [name, testid, i] of [['conversation body', 'agent-conversation-body-error', 2], ['partial body', 'agent-partial-body-error', 3]] as const) {
    it(`the ${name} error is the bordered box`, async () => {
      route(surfaces[i].isRetried);
      const root = await surfaces[i].open();
      const box = byId(root, testid)!;
      expect(box.getAttribute('role')).toBe('alert');
      expect(box.textContent).not.toBe('');
      for (const c of BOX) expect(box.classList.contains(c), c).toBe(true);
      expect(box.classList.contains('text-xs')).toBe(false);
    });
  }
});
