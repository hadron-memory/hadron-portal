import { afterEach, expect, it } from 'vitest';
import { mountComponent, type Mounted } from '$lib/test/mountComponent';
import NodeClassBadge from './NodeClassBadge.svelte';

const mounted: Mounted<Record<string, unknown>>[] = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); });
const badge = (nodeType: string | null | undefined) => {
  const m = mountComponent(NodeClassBadge as never, { nodeType } as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  return m.target.querySelector('[data-testid="node-class-badge"]')!;
};

// portal#2695: the class is said in words, both ways.
it('says Instruction for system and Knowledge for every other type', () => {
  expect(badge('system').textContent).toBe('Instruction');
  expect(badge('system').getAttribute('data-node-class')).toBe('instruction');
  for (const type of ['info', 'task', 'record', '', null, undefined]) expect(badge(type).textContent).toBe('Knowledge');
});
