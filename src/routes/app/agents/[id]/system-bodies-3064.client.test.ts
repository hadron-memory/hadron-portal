/**
 * portal#3064 slice 2: Chatbot Control's list carries no body field. The `data` of a conversation and the `content` of a
 * partial are read one node at a time, when its sub-tab opens.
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

const memory = { id: 'mem-sys', urn: 'hrn:mem:x:sys', name: 'Sys', organizationId: null, visibility: 'PRIVATE' };
const row = (id: string, loc: string, name: string) => ({ id, memoryId: 'mem-sys', loc, name, nodeType: 'note', description: null });
const LIST = [row('c1', 'conversations:setup', 'Setup'), row('p1', 'prompts:partials:tone', 'Tone')];
const reply = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
const urls = () => fetchMock.mock.calls.map((c) => String(c[0]));
// A Response body resolves over macrotasks (and Retry's focus step adds a few turns), so wait one between ticks.
const settle = async () => { for (let i = 0; i < 4; i++) { await tick(); await new Promise((r) => setTimeout(r, 5)); } };

function route(nodeAnswer: (loc: string) => Promise<Response>) {
  fetchMock.mockImplementation((u: string) => {
    const url = new URL(String(u), 'http://x');
    if (url.searchParams.get('scope') === 'system') return reply({ nodes: LIST, nextCursor: null });
    if (url.searchParams.get('scope') === 'node') return nodeAnswer(url.searchParams.get('loc')!);
    return reply({ nodes: [], nextCursor: null });
  });
}

async function mountChatbot() {
  const data = await pageData('a', { mentionOnly: false }, { systemMemoryId: 'mem-sys', memoryItems: [{ id: 'mi', role: 'write', memory }] });
  const props = reactiveProps<Record<string, unknown>>({ data, form: null });
  const m = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await tick();
  click(m.target, 'Chatbot Control');
  await settle();
  return m;
}
function click(root: HTMLElement, label: string) {
  [...root.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith(label))?.click();
  flushSync();
}
const cell = (root: HTMLElement, text: string) => [...root.querySelectorAll<HTMLElement>('tr, [role="row"], button, a')].find((e) => e.textContent?.includes(text));

describe('Chatbot Control reads a body only for the node that is opened', () => {
  it('the list read asks for no body, and no node read happens until a row is opened', async () => {
    route(() => reply({ node: { id: 'c1', loc: 'conversations:setup', data: {}, content: null } }));
    await mountChatbot();
    expect(urls().filter((u) => u.includes('scope=node'))).toEqual([]);
  });

  it('opening a conversation reads its data once and shows goals and signals', async () => {
    route(() => reply({ node: { id: 'c1', loc: 'conversations:setup', data: { goalDescriptions: ['Learn the name'], goalSignals: ['name_given'] }, content: null } }));
    const m = await mountChatbot();
    cell(m.target, 'Setup')!.click();
    flushSync();
    await settle();
    expect(urls().filter((u) => u.includes('scope=node'))).toEqual(['/api/agent-nodes?agent=a&scope=node&loc=conversations%3Asetup']);
    expect(m.target.textContent).toContain('Learn the name');
    expect(m.target.textContent).toContain('name_given');
  });

  it('opening a partial reads its content', async () => {
    route(() => reply({ node: { id: 'p1', loc: 'prompts:partials:tone', data: null, content: 'Be warm.' } }));
    const m = await mountChatbot();
    cell(m.target, 'Tone')!.click();
    flushSync();
    await settle();
    expect(m.target.textContent).toContain('Be warm.');
    expect(m.target.textContent).not.toContain('No content.');
  });

  it('a failed read says so with Retry, and never "No content."', async () => {
    let fail = true;
    route(() => (fail ? reply({ error: 'x' }, 502) : reply({ node: { id: 'p1', loc: 'prompts:partials:tone', data: null, content: 'Be warm.' } })));
    const m = await mountChatbot();
    cell(m.target, 'Tone')!.click();
    flushSync();
    await settle();
    expect(m.target.querySelector('[data-testid="agent-partial-body-error"]')?.textContent).toMatch(/Could not load/);
    expect(m.target.textContent).not.toContain('No content.');
    fail = false;
    click(m.target, 'Retry');
    await settle();
    expect(m.target.textContent).toContain('Be warm.');
  });

  it('shows loading while the read is out, and says "No content." only for a read that came back empty', async () => {
    let release!: (r: Response) => void;
    route(() => new Promise<Response>((r) => (release = r)));
    const m = await mountChatbot();
    cell(m.target, 'Tone')!.click();
    flushSync();
    await settle();
    expect(m.target.querySelector('[data-testid="agent-partial-body-status"]')?.textContent).toMatch(/Loading/);
    expect(m.target.textContent).not.toContain('No content.');
    release(new Response(JSON.stringify({ node: { id: 'p1', loc: 'prompts:partials:tone', data: null, content: null } }), { status: 200 }));
    await settle();
    expect(m.target.textContent).toContain('No content.');
  });

  it('an open sub-tab does not outlive its agent: navigating to another agent shows the Overview and reads that agent\'s body when opened', async () => {
    route((loc) => reply({ node: { id: 'p1', loc, data: null, content: 'Be warm.' } }));
    const data = await pageData('a', { mentionOnly: false }, { systemMemoryId: 'mem-sys', memoryItems: [{ id: 'mi', role: 'write', memory }] });
    const props = reactiveProps<Record<string, unknown>>({ data, form: null });
    const m = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
    mounted.push(m);
    await tick();
    click(m.target, 'Chatbot Control');
    await settle();
    cell(m.target, 'Tone')!.click();
    flushSync();
    await settle();
    expect(m.target.textContent).toContain('Be warm.');
    const next = data as { agent: Record<string, unknown> };
    props.data = { ...data, agent: { ...next.agent, id: 'b' } };
    await settle();
    // Not a blank partial view whose body was never asked for: back on the Overview, with the list of the new scope.
    expect(m.target.querySelector('[data-testid="agent-partial-body-status"]')).toBeNull();
    await settle();
    await settle();
    cell(m.target, 'Tone')!.click();
    flushSync();
    await settle();
    expect(urls().filter((u) => u.includes('scope=node') && u.includes('agent=b'))).toHaveLength(1);
    expect(m.target.textContent).toContain('Be warm.');
  });
});
