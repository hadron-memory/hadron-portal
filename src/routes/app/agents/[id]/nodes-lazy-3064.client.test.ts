/**
 * portal#3064: the Agent page reads no nodes until a tab that shows them opens. The Nodes tab and Chatbot Control call
 * /api/agent-nodes on first open; the answer stays for the life of the page.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import Page from './+page.svelte';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { pageData } from './page-fixture';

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
const slim = (n: number, loc = `docs:n${n}`) => ({
  id: `node-${n}`, memoryId: 'mem-1', memory, loc, name: `Node ${n}`, tags: [], seq: n, nodeType: 'note',
  description: null, isRunnable: false, outgoingEdges: [],
});
const reply = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
const urls = () => fetchMock.mock.calls.map((c) => String(c[0]));

let lastProps: Record<string, unknown> | null = null;
async function mountAgent(override: Record<string, unknown> = {}) {
  const data = await pageData('a', { mentionOnly: false }, { memoryItems: [{ id: 'mi', role: 'write', memory }], ...override });
  const props = reactiveProps<Record<string, unknown>>({ data, form: null });
  const m = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  lastProps = props;
  await tick();
  return m;
}
function openTab(root: HTMLElement, label: string) {
  [...root.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith(label))?.click();
  flushSync();
}
const settle = async () => { for (let i = 0; i < 6; i++) await tick(); };
const btn = (root: HTMLElement, label: string) => [...root.querySelectorAll('button')].find((b) => b.textContent?.trim().includes(label));

describe('agent Nodes tab loads on open (#3064)', () => {
  it('reads no nodes while the page opens on another tab', async () => {
    await mountAgent({ systemMemoryId: 'mem-sys' });
    await settle();
    expect(urls().filter((u) => u.includes('/api/agent-nodes'))).toEqual([]);
  });

  it('reads once as the Nodes tab opens, shows the same rows, and does not read again on return', async () => {
    fetchMock.mockImplementation(() => reply({ nodes: [slim(1), slim(2)], total: 2, nextCursor: null }));
    const m = await mountAgent();
    openTab(m.target, 'Nodes');
    await settle();
    expect(urls()).toEqual(['/api/agent-nodes?agent=a&scope=nodes']);
    expect(m.target.textContent).toContain('Node 1');
    expect(m.target.textContent).toContain('Node 2');
    openTab(m.target, 'Profile');
    openTab(m.target, 'Nodes');
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(m.target.textContent).toContain('Node 1');
  });

  it('a reload of the same agent keeps what was read; another agent reads afresh', async () => {
    fetchMock.mockImplementation(() => reply({ nodes: [slim(1)], total: 1, nextCursor: null }));
    const m = await mountAgent();
    openTab(m.target, 'Nodes');
    await settle();
    // Every form action invalidates the page: same agent id, new objects.
    const data = lastProps!.data as { agent: Record<string, unknown> };
    lastProps!.data = { ...data, agent: { ...data.agent } };
    await settle();
    openTab(m.target, 'Profile');
    openTab(m.target, 'Nodes');
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(m.target.textContent).toContain('Node 1');
    lastProps!.data = { ...data, agent: { ...data.agent, id: 'b' } };
    await settle();
    openTab(m.target, 'Profile');
    openTab(m.target, 'Nodes');
    await settle();
    expect(urls()).toEqual(['/api/agent-nodes?agent=a&scope=nodes', '/api/agent-nodes?agent=b&scope=nodes']);
  });

  it('another agent opened while the first one\'s read is in flight shows only its own nodes', async () => {
    let releaseA!: (r: Response) => void;
    fetchMock.mockImplementation((u: string) => String(u).includes('agent=a&')
      ? new Promise<Response>((r) => (releaseA = r))
      : reply({ nodes: [slim(7)], total: 1, nextCursor: null }));
    const m = await mountAgent();
    openTab(m.target, 'Nodes');
    await settle();
    const data = lastProps!.data as { agent: Record<string, unknown> };
    lastProps!.data = { ...data, agent: { ...data.agent, id: 'b' } };
    openTab(m.target, 'Profile');
    openTab(m.target, 'Nodes');
    await settle();
    expect(m.target.textContent).toContain('Node 7');
    releaseA(new Response(JSON.stringify({ nodes: [slim(1)], total: 1, nextCursor: null })));
    await settle();
    expect(m.target.textContent).toContain('Node 7');
    expect(m.target.textContent).not.toContain('Node 1');
  });

  it('switching agents while Nodes stays open reads the new agent, and the old agent\'s late answer lands nowhere', async () => {
    let releaseA!: (r: Response) => void;
    fetchMock.mockImplementation((u: string) => String(u).includes('agent=a&')
      ? new Promise<Response>((r) => (releaseA = r))
      : reply({ nodes: [slim(7)], total: 1, nextCursor: null }));
    const m = await mountAgent();
    openTab(m.target, 'Nodes');
    await settle();
    const data = lastProps!.data as { agent: Record<string, unknown> };
    lastProps!.data = { ...data, agent: { ...data.agent, id: 'b' } };
    await settle();
    await settle();
    expect(urls()).toEqual(['/api/agent-nodes?agent=a&scope=nodes', '/api/agent-nodes?agent=b&scope=nodes']);
    expect(m.target.textContent).toContain('Node 7');
    releaseA(new Response(JSON.stringify({ nodes: [slim(1)], total: 1, nextCursor: null })));
    await settle();
    expect(m.target.textContent).toContain('Node 7');
    expect(m.target.textContent).not.toContain('Node 1');
  });

  it('adding or removing an attached memory reads again; an unrelated reload does not', async () => {
    fetchMock.mockImplementation(() => reply({ nodes: [slim(1)], total: 1, nextCursor: null }));
    const m = await mountAgent();
    openTab(m.target, 'Nodes');
    await settle();
    const data = lastProps!.data as { agent: { memoryItems: Array<Record<string, unknown>> } };
    openTab(m.target, 'Profile');
    lastProps!.data = { ...data, agent: { ...data.agent, name: 'Renamed' } };
    await settle();
    openTab(m.target, 'Nodes');
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    openTab(m.target, 'Profile');
    lastProps!.data = { ...data, agent: { ...data.agent, memoryItems: [...data.agent.memoryItems, { id: 'mi2', role: 'read', memory: { ...memory, id: 'mem-2', urn: 'hrn:mem:x:two' } }] } };
    await settle();
    openTab(m.target, 'Nodes');
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('changing the system memory reads Chatbot Control again', async () => {
    fetchMock.mockImplementation((u: string) => reply({ nodes: String(u).includes('scope=system') ? [{ ...slim(9, 'conversations:setup'), memoryId: 'mem-sys', data: {}, content: '' }] : [], nextCursor: null }));
    const m = await mountAgent({ systemMemoryId: 'mem-sys' });
    openTab(m.target, 'Chatbot Control');
    await settle();
    const data = lastProps!.data as { agent: Record<string, unknown> };
    openTab(m.target, 'Profile');
    lastProps!.data = { ...data, agent: { ...data.agent, systemMemoryId: 'mem-sys-2' } };
    await settle();
    openTab(m.target, 'Chatbot Control');
    await settle();
    expect(urls().filter((u) => u.includes('scope=system'))).toHaveLength(2);
  });

  it('Chatbot Control does not say "No conversations yet" while loading or after a failed read', async () => {
    let release!: (r: Response) => void;
    fetchMock.mockImplementation(() => new Promise<Response>((r) => (release = r)));
    const m = await mountAgent({ systemMemoryId: 'mem-sys' });
    openTab(m.target, 'Chatbot Control');
    await settle();
    expect(m.target.textContent).not.toContain('No conversations yet');
    release(new Response('{}', { status: 502 }));
    await settle();
    expect(m.target.textContent).not.toContain('No conversations yet');
    expect(m.target.textContent).toContain('Could not load this agent’s conversations');
  });

  it('a failed read offers Retry, which asks again and shows the rows', async () => {
    fetchMock.mockImplementationOnce(() => reply({ error: 'x' }, 502)).mockImplementation(() => reply({ nodes: [slim(1)], total: 1, nextCursor: null }));
    const m = await mountAgent();
    openTab(m.target, 'Nodes');
    await settle();
    expect(m.target.querySelector('[data-testid="agent-nodes-error"]')!.textContent).not.toContain('below');
    btn(m.target, 'Retry')!.click();
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(m.target.textContent).toContain('Node 1');
    expect(m.target.querySelector('[data-testid="agent-nodes-error"]')!.textContent).toBe('');
  });

  it('keeps a loading region mounted before its text, then fills it', async () => {
    let release!: (r: Response) => void;
    fetchMock.mockImplementation(() => new Promise<Response>((r) => (release = r)));
    const m = await mountAgent();
    openTab(m.target, 'Nodes');
    const region = m.target.querySelector('[data-testid="agent-nodes-status"]');
    expect(region).not.toBeNull();
    expect(region!.getAttribute('role')).toBe('status');
    await settle();
    expect(region!.textContent).toContain('Loading');
    release(new Response(JSON.stringify({ nodes: [slim(1)], total: 1, nextCursor: null })));
    await settle();
    expect(m.target.querySelector('[data-testid="agent-nodes-status"]')).toBe(region);
    expect(region!.textContent).not.toContain('Loading');
  });

  it('says there are no nodes for an empty answer', async () => {
    fetchMock.mockImplementation(() => reply({ nodes: [], total: 0, nextCursor: null }));
    const m = await mountAgent();
    openTab(m.target, 'Nodes');
    await settle();
    expect(m.target.querySelector('[data-testid="agent-nodes-status"]')!.textContent).toContain('No nodes');
  });

  it('a failed read shows agentNodesError\'s message and no list that looks empty', async () => {
    fetchMock.mockImplementation(() => reply({ error: 'Could not read the nodes' }, 502));
    const m = await mountAgent();
    openTab(m.target, 'Nodes');
    await settle();
    const alert = m.target.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('Could not load this agent’s nodes');
    expect(m.target.querySelector('[data-testid="agent-nodes-status"]')!.textContent).not.toContain('No nodes');
  });

  it('past the bound it says so and Show more loads the next page', async () => {
    fetchMock
      .mockImplementationOnce(() => reply({ nodes: [slim(1), slim(2)], total: 3, nextCursor: '0.2' }))
      .mockImplementationOnce(() => reply({ nodes: [slim(3)], nextCursor: null }));
    const m = await mountAgent();
    openTab(m.target, 'Nodes');
    await settle();
    expect(m.target.textContent).toMatch(/Showing the first 2 of 3 nodes/);
    btn(m.target, 'Show more')!.click();
    await settle();
    expect(urls()[1]).toBe('/api/agent-nodes?agent=a&scope=nodes&cursor=0.2');
    expect(m.target.textContent).toContain('Node 3');
    expect(btn(m.target, 'Show more')).toBeUndefined();
    expect(m.target.textContent).not.toMatch(/Showing the first/);
  });

  it('past the bound with no total from the server it still says the list is cut', async () => {
    fetchMock
      .mockImplementationOnce(() => reply({ nodes: [slim(1), slim(2)], nextCursor: '0.2' }))
      .mockImplementationOnce(() => reply({ nodes: [slim(3)], nextCursor: null }));
    const m = await mountAgent();
    openTab(m.target, 'Nodes');
    await settle();
    expect(m.target.textContent).toMatch(/Showing the first 2 nodes, and there may be more/);
    expect(btn(m.target, 'Show more')).toBeDefined();
    btn(m.target, 'Show more')!.click();
    await settle();
    expect(m.target.textContent).not.toMatch(/there may be more/);
    expect(m.target.textContent).toContain('Node 3');
  });

  it('with an exact total the one notice is the browser\'s, not a second one', async () => {
    fetchMock.mockImplementationOnce(() => reply({ nodes: [slim(1), slim(2)], total: 3, nextCursor: '0.2' }));
    const m = await mountAgent();
    openTab(m.target, 'Nodes');
    await settle();
    expect(m.target.textContent).not.toMatch(/there may be more/);
    expect(m.target.textContent).toMatch(/Showing the first 2 of 3 nodes/);
  });

  it('Chatbot Control reads the system memory when it opens, not before, and not for the Nodes tab', async () => {
    fetchMock.mockImplementation((u: string) => reply(String(u).includes('scope=system')
      ? { nodes: [{ ...slim(9, 'conversations:setup'), memoryId: 'mem-sys', data: {}, content: '' }], nextCursor: null }
      : { nodes: [slim(1)], total: 1, nextCursor: null }));
    const m = await mountAgent({ systemMemoryId: 'mem-sys' });
    openTab(m.target, 'Nodes');
    await settle();
    expect(urls()).toEqual(['/api/agent-nodes?agent=a&scope=nodes']);
    openTab(m.target, 'Chatbot Control');
    await settle();
    expect(urls()).toEqual(['/api/agent-nodes?agent=a&scope=nodes', '/api/agent-nodes?agent=a&scope=system']);
    expect(m.target.textContent).toContain('conversations:setup');
  });
});
