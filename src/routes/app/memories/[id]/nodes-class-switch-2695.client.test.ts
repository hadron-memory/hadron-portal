/**
 * portal#2695: the memory's Nodes tab opens on Knowledge, or on Instructions in a system-class memory, and the switch
 * above it changes the view through the URL's `class=`. The default is pinned both ways.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createRawSnippet, flushSync } from 'svelte';
import { mountComponent, tick, wait, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { resetStubPage, setStubPage } from '$lib/test/stubs/app-stores';
import { navigationCalls, resetNavigationCalls } from '$lib/test/stubs/app-navigation';
import Layout from './+layout.svelte';

let mounted: Mounted<Record<string, unknown>> | undefined;
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn(async () => new Response(JSON.stringify({ rows: [], hasMore: false, endCursor: null }), { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
  try { window.localStorage.clear(); } catch { /* ignore */ }
  resetNavigationCalls();
});
afterEach(() => { mounted?.unmount(); resetStubPage(); vi.unstubAllGlobals(); });

async function mountNodes(memoryClass: string, search = '') {
  setStubPage(`http://localhost/app/memories/mem-1/nodes${search}`, { id: 'mem-1' });
  const props = reactiveProps<Record<string, unknown>>({
    data: {
      graph: { id: 'mem-1', urn: 'hrn:mem:acme.com:m', name: 'M', class: memoryClass, isEncrypted: false, schema: null },
      canWriteMemory: true, canManageMemory: true, graphNodes: [], user: { id: 'u1' }, org: null,
    },
    children: createRawSnippet(() => ({ render: () => '<p></p>' })),
  });
  mounted = mountComponent(Layout as never, props as never) as Mounted<Record<string, unknown>>;
  await tick(); await wait(5); flushSync();
  return mounted;
}
const reads = () => fetchMock.mock.calls.map((c) => String(c[0])).filter((u) => u.includes('/nodes/page'));
const pressed = (m: Mounted<Record<string, unknown>>) =>
  [...m.target.querySelectorAll<HTMLButtonElement>('[data-testid="node-class-switch"] button')].filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent?.trim());

it('opens on Knowledge in a memory of another class, with the reads unchanged', async () => {
  const m = await mountNodes('knowledge');
  expect(pressed(m)).toEqual(['Knowledge']);
  expect(reads()).toEqual(['/app/memories/mem-1/nodes/page?offset=0']);
});

it('opens on Instructions in a system-class memory, and the reads name the instruction class', async () => {
  const m = await mountNodes('system');
  expect(pressed(m)).toEqual(['Instructions']);
  expect(reads()).toEqual(['/app/memories/mem-1/nodes/page?offset=0&class=instructions']);
});

it('the URL wins over the default, both ways', async () => {
  expect(pressed(await mountNodes('system', '?class=knowledge'))).toEqual(['Knowledge']);
  mounted!.unmount(); resetStubPage(); fetchMock.mockClear();
  const m = await mountNodes('knowledge', '?class=instructions');
  expect(pressed(m)).toEqual(['Instructions']);
  expect(reads()).toEqual(['/app/memories/mem-1/nodes/page?offset=0&class=instructions']);
});

it('picking the other view puts it in the URL, keeping the rest of it', async () => {
  const m = await mountNodes('knowledge', '?foo=1');
  [...m.target.querySelectorAll<HTMLButtonElement>('[data-testid="node-class-switch"] button')].find((b) => b.textContent?.trim() === 'Instructions')!.click();
  flushSync();
  const call = navigationCalls.find((c) => c.fn === 'goto');
  expect(call).toBeDefined();
  const target = new URL(String(call!.args[0]), 'http://localhost');
  expect(target.pathname).toBe('/app/memories/mem-1/nodes');
  expect(target.searchParams.get('class')).toBe('instructions');
  expect(target.searchParams.get('foo')).toBe('1');
});
