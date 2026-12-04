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

// portal#2943: at 390px the badge was cut at the scroll edge. The badge and the type do not wrap. Whether the badge
// really comes into view when the table scrolls is a browser question: pnpm test:node-list-type-cell-layout (portal#2961).
it('the Type cell and its badge row do not wrap', () => {
  const m = mountComponent(NodeList as never, { nodes: [node('conv', 'system')], memoryUrn: 'hrn:mem:acme.com:m' } as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  flushSync();
  const badge = m.target.querySelector('[data-testid="node-class-badge"]')!;
  const cell = badge.closest('td')!;
  expect(cell.classList.contains('whitespace-nowrap')).toBe(true);
  expect(badge.parentElement!.classList.contains('flex-wrap')).toBe(false);
});

// portal#2943 (UX P2): the table is fixed-layout, so nowrap does not size the cell. A long type must truncate
// inside its cell, with the full type on hover, and never paint over the next cell.
it('a long type truncates inside the Type cell and keeps its full text as the title', () => {
  const m = mountComponent(NodeList as never, { nodes: [node('rec', 'decision-record')], memoryUrn: 'hrn:mem:acme.com:m' } as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  flushSync();
  const badge = m.target.querySelector('[data-testid="node-class-badge"]')!;
  const cell = badge.closest('td')!;
  const chip = [...cell.querySelectorAll('span')].find((s) => s.textContent === 'decision-record')!;
  expect(cell.classList.contains('overflow-hidden')).toBe(true);
  expect(chip.classList.contains('truncate')).toBe(true);
  expect(chip.classList.contains('min-w-0')).toBe(true);
  expect(chip.getAttribute('title')).toBe('decision-record');
  expect(badge.classList.contains('shrink-0')).toBe(true);
});
