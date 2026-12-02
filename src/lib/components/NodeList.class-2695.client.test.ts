import { afterEach, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, type Mounted } from '$lib/test/mountComponent';
import NodeList from './NodeList.svelte';

const mounted: Mounted<Record<string, unknown>>[] = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); });
const node = (id: string, nodeType: string) => ({ id, memoryId: 'm1', memory: { id: 'm1', urn: 'hrn:mem:acme.com:m', name: 'm' }, nodeType, loc: id, name: id, description: null, tags: [] });

// portal#2695: a listed node says which class it is in.
it('the Type cell says Instruction or Knowledge in words, beside the type', () => {
  const m = mountComponent(NodeList as never, { nodes: [node('conv', 'system'), node('note', 'info')], memoryUrn: 'hrn:mem:acme.com:m' } as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  flushSync();
  const cell = (name: string) => [...m.target.querySelectorAll('tbody tr')].find((tr) => tr.textContent?.includes(name))!;
  expect(cell('conv').querySelector('[data-testid="node-class-badge"]')?.textContent).toBe('Instruction');
  expect(cell('conv').textContent).toContain('system');
  expect(cell('note').querySelector('[data-testid="node-class-badge"]')?.textContent).toBe('Knowledge');
});
