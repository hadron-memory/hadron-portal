// portal#2838: turning a property column on or off is live. The owner learns
// which rows are on screen only while a property column is on (that is when it
// reads `properties`), and the reader keeps the page they were on.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import NodeList from './NodeList.svelte';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
});

const nodes = Array.from({ length: 30 }, (_, i) => ({
  id: `n${i}`, memoryId: 'm1', memory: { id: 'm1', urn: 'hrn:mem:acme.com:mem', name: 'mem' },
  nodeType: 'info', loc: `node-${String(i).padStart(2, '0')}`, name: `Node ${i}`, description: null, tags: [],
})) as never;

function mountList() {
  const onvisiblenodes = vi.fn();
  const props = reactiveProps<Record<string, unknown>>({ nodes, propertyColumns: [] as string[], propertyData: {}, onvisiblenodes });
  const m = mountComponent(NodeList as never, props as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  flushSync();
  return { m, props, onvisiblenodes };
}

const headers = (root: HTMLElement) => [...root.querySelectorAll('th')].map((th) => th.textContent?.trim());
const nextPage = (root: HTMLElement) => [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Next')!;

describe('NodeList property columns, live (#2838)', () => {
  it('with no property column on, never asks the owner for rows (no properties read, acceptance 1)', () => {
    const { onvisiblenodes } = mountList();
    expect(onvisiblenodes).not.toHaveBeenCalled();
  });

  it('turning a column on adds it in place, keeps the page, and asks for the rows on that page only (acceptance 2)', () => {
    const { m, props, onvisiblenodes } = mountList();
    nextPage(m.target).click();
    flushSync();
    expect(m.target.textContent).toMatch(/Page 2 of 2/);

    props.propertyColumns = ['stage'];
    flushSync();
    expect(headers(m.target)).toContain('stage');
    expect(m.target.textContent).toMatch(/Page 2 of 2/);
    expect(onvisiblenodes).toHaveBeenCalled();
    const ids = onvisiblenodes.mock.lastCall![0] as string[];
    expect(ids).toEqual(['n25', 'n26', 'n27', 'n28', 'n29']);

    props.propertyData = { n25: { stage: 'seed' } };
    flushSync();
    expect(m.target.querySelector('[data-property-column="stage"]')?.textContent?.trim()).toBe('seed');
  });

  it('turning the last column off removes it', () => {
    const { m, props } = mountList();
    props.propertyColumns = ['stage'];
    flushSync();
    expect(headers(m.target)).toContain('stage');
    props.propertyColumns = [];
    flushSync();
    expect(headers(m.target)).not.toContain('stage');
  });
});
