import { afterEach, expect, it } from 'vitest';
import { mountComponent, type Mounted } from '$lib/test/mountComponent';
import NodeClassSwitch from './NodeClassSwitch.svelte';

const mounted: Mounted<Record<string, unknown>>[] = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); });
const hint = (value: 'knowledge' | 'instructions') => {
  const m = mountComponent(NodeClassSwitch as never, { value, onselect: () => {} } as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  return m.target.querySelector('[data-testid="node-class-hint"]')!.textContent!.trim();
};

// portal#2943: ground rule 3, one title. The hint does not open with its own button's label, and it
// does not name tasks as knowledge (hrn:node:hadronmemory.com:specs:cor:dmo:020:04 moves tasks to the instruction class).
it('says the Instructions hint without repeating its label', () => {
  const text = hint('instructions');
  expect(text).toBe('Conversations, stages, prompts and boot prompts that tell an LLM what to do.');
  expect(text.startsWith('Instructions')).toBe(false);
});
it('says the Knowledge hint without repeating its label or naming tasks', () => {
  const text = hint('knowledge');
  expect(text).toBe('Notes, references, records and every other node that is not an instruction.');
  expect(text.startsWith('Knowledge')).toBe(false);
  expect(text).not.toMatch(/task/i);
});
