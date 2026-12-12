// portal#3057 (BLIND F6): the layout re-keys the Nodes browser on the viewer, so a gated memory name one
// viewer could read is not served to the next viewer of the same mounted layout. Driven through the real
// layout, not its source text. Mutant: drop `data.user?.id` from the {#key} in +layout.svelte.
import { afterEach, expect, it, vi } from 'vitest';
import { createRawSnippet } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { resetStubPage, setStubPage } from '$lib/test/stubs/app-stores';
import Layout from './+layout.svelte';

let mounted: Mounted<Record<string, unknown>> | undefined;
afterEach(() => { mounted?.unmount(); mounted = undefined; resetStubPage(); vi.unstubAllGlobals(); window.localStorage.clear(); });

const segment = (memoryId: string, loc: string) => ({
  id: `segment:${memoryId}:${loc}`, memoryId, loc, name: loc, description: null, nodeType: '', tags: [], hasNode: false, sourceMemoryName: null,
});

it('a viewer change on the mounted layout drops the previous viewer’s readable memory name', async () => {
  window.localStorage.setItem('hadron:memoryBrowser:nodesPane', 'tree');
  setStubPage('http://localhost/app/memories/mem-1/nodes', { id: 'mem-1' });
  const lookups: string[] = [];
  let readableFor = 'viewer-1';
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://localhost');
    if (url.pathname.endsWith('/nodes/memory-name')) {
      lookups.push(readableFor);
      return Promise.resolve(new Response(JSON.stringify({ name: readableFor === 'viewer-1' ? 'Readable before' : null })));
    }
    if (url.pathname.endsWith('/nodes/children')) {
      const rows = [segment('mem-1', 'a'), segment('base-1', 'a')];
      return Promise.resolve(url.searchParams.get('parent') === ''
        ? new Response(JSON.stringify({ rows, hasMore: false, endCursor: null, shadows: [] }))
        : new Response('unavailable', { status: 503 }));
    }
    return Promise.resolve(new Response('{}', { status: 404 }));
  });
  const props = reactiveProps<Record<string, unknown>>({
    data: {
      graph: { id: 'mem-1', urn: 'hrn:mem:acme.com:shared', name: 'Shared', class: 'knowledge', isEncrypted: false },
      canWriteMemory: false, canManageMemory: false, graphNodes: [], user: { id: 'viewer-1' }, org: null,
    },
    children: createRawSnippet(() => ({ render: () => '<p>child</p>' })),
  });
  mounted = mountComponent(Layout as never, props as never) as Mounted<Record<string, unknown>>;
  const target = mounted.target;
  const failed = () => [...target.querySelectorAll('[data-testid="tree-failed"] > span')].map((s) => s.textContent);
  const openAll = async () => {
    await vi.waitFor(() => expect(target.querySelectorAll('button[aria-label="Expand"]')).toHaveLength(2));
    for (const b of target.querySelectorAll<HTMLButtonElement>('button[aria-label="Expand"]')) b.click();
  };
  await openAll();
  await vi.waitFor(() => expect(failed()).toContain('Could not load folder a from Readable before.'));

  readableFor = 'viewer-2';
  props.data = { ...(props.data as Record<string, unknown>), user: { id: 'viewer-2' } };
  await tick();
  await openAll();
  await vi.waitFor(() => expect(failed()).toEqual(['Could not load folder a.', 'Could not load inherited folder a.']));
  expect(target.textContent).not.toContain('Readable before');
  expect(lookups).toEqual(['viewer-1', 'viewer-2']);
});
