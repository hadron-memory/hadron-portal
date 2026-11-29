/**
 * #2726 item 3 — rows present but a search that matches none of them. The
 * table (header row, empty body) still sits under the header panel, so the
 * panel stays attached (`border-b-0`). The filter is internal state, so this
 * needs a mounted component, not an SSR render.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import NodeList from './NodeList.svelte';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); });

const node = {
  id: 'n1', memoryId: 'm1', memory: { id: 'm1', urn: 'micromentor.org::mmdata', name: 'mmdata' },
  nodeType: 'info', loc: 'preflight', name: 'Preflight', description: null, tags: [],
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('a filter that matches nothing keeps the header attached (#2726)', () => {
  it('rows exist, the search hides them all: the header panel stays border-b-0', async () => {
    const m = mountComponent(NodeList as never, { nodes: [node], memoryUrn: 'micromentor.org::mmdata' } as never) as Mounted<Record<string, unknown>>;
    mounted.push(m);
    await tick(3);
    flushSync();
    const panel = () => document.querySelector<HTMLElement>('[data-testid="table-header"]')!;
    expect(panel()).not.toBeNull(); // oracle: the header rendered
    expect(panel().className).toContain('border-b-0');
    const input = document.querySelector<HTMLInputElement>('input[placeholder="Search nodes..."]')!;
    input.value = 'zzz-matches-nothing';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await tick(3);
    flushSync();
    expect(document.body.textContent).not.toContain('Preflight'); // oracle: the filter hid the row
    expect(panel().className).toContain('border-b-0');
  });
});
