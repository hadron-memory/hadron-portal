/**
 * portal#2838: property columns on the memory Nodes tab (the surface Eden
 * confirmed on the dispatch, chat seq 163468), with an object type choice. The
 * values are read only while a property column is on, and only for the rows on
 * screen; the choices come from the memory's schema, plus an undeclared field
 * by name wherever the collection can carry one.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, wait, type Mounted } from '$lib/test/mountComponent';
import LazyNodesBrowser from './LazyNodesBrowser.svelte';

const MEM = 'mem-1';
const node = (i: number) => ({
  id: `n${i}`, loc: `a:n${i}`, name: `Node ${i}`, description: null, nodeType: 'info', tags: [], memoryId: MEM,
  memory: { id: MEM, urn: 'hrn:mem:acme.com:m', name: 'M' },
});
const SCHEMA = {
  objectTypes: {
    competitor: { fields: { stage: { type: 'enum', values: ['seed', 'a'] }, name: { type: 'text' } } },
    vendor: { strict: true, fields: { region: { type: 'text' } } },
  },
};

let pages: string[];
let propertyReads: string[][];
let properties: Record<string, Record<string, unknown> | null>;

beforeEach(() => {
  pages = [];
  propertyReads = [];
  properties = { n1: { stage: 'seed', extra: 'x1' }, n2: { name: 'Beta Co' }, n3: null };
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url === '/api/nodes/properties') {
      const { refs } = JSON.parse(String(init?.body)) as { refs: string[] };
      propertyReads.push(refs);
      return new Response(JSON.stringify({ rows: refs.map((id) => ({ id, properties: properties[id] ?? null })), unavailable: [], omitted: [] }), { status: 200 });
    }
    pages.push(url.replace(/^.*\/nodes\//, ''));
    return new Response(JSON.stringify({ rows: [node(1), node(2), node(3)], hasMore: false }), { status: 200 });
  });
  try { window.localStorage.clear(); } catch { /* ignore */ }
});

const mounted: Array<{ unmount: () => void }> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  vi.unstubAllGlobals();
});

async function mount(schema: unknown = SCHEMA) {
  const m = mountComponent(LazyNodesBrowser as never, { memoryId: MEM, schema } as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await settle();
  return m;
}
const settle = async () => { await wait(5); flushSync(); await wait(5); flushSync(); };
const q = (m: Mounted<Record<string, unknown>>, sel: string) => m.target.querySelector(sel);
const choices = (m: Mounted<Record<string, unknown>>) =>
  [...m.target.querySelectorAll<HTMLInputElement>('[data-testid="nodes-property-column"]')].map((c) => c.value);
const choose = async (m: Mounted<Record<string, unknown>>, field: string) => {
  const box = [...m.target.querySelectorAll<HTMLInputElement>('[data-testid="nodes-property-column"]')].find((c) => c.value === field);
  expect(box, `no column choice ${field}`).toBeTruthy();
  box!.click();
  await settle();
};
const pickType = async (m: Mounted<Record<string, unknown>>, value: string) => {
  const sel = q(m, '[data-testid="nodes-object-type"]') as HTMLSelectElement;
  expect(sel).toBeTruthy();
  sel.value = value;
  sel.dispatchEvent(new Event('change', { bubbles: true }));
  await settle();
};
const cellOf = (m: Mounted<Record<string, unknown>>, name: string, field: string) => {
  const row = [...m.target.querySelectorAll('tr')].find((r) => r.textContent?.includes(name));
  return row?.querySelector(`[data-property-column="${field}"]`)?.textContent?.trim() ?? null;
};
const headers = (m: Mounted<Record<string, unknown>>) => [...m.target.querySelectorAll('th')].map((th) => th.textContent?.trim());

describe('Nodes tab property columns (#2838)', () => {
  it('with no property column on, reads no properties at all (acceptance 1)', async () => {
    const m = await mount();
    expect(m.target.textContent).toContain('Node 1');
    expect(propertyReads).toEqual([]);
    expect(pages).toEqual(['page?offset=0']);
  });

  it('the object type choice lists the declared collections and narrows the list on the server', async () => {
    const m = await mount();
    const sel = q(m, '[data-testid="nodes-object-type"]') as HTMLSelectElement;
    expect([...sel.options].map((o) => o.value)).toEqual(['', 'competitor', 'vendor']);
    await pickType(m, 'competitor');
    expect(pages.at(-1)).toBe('page?offset=0&objectType=competitor');
  });

  it('turning a column on reads the properties of the rows on screen and shows them; a missing value is blank (acceptance 2, 3)', async () => {
    const m = await mount();
    await pickType(m, 'competitor');
    await choose(m, 'stage');
    expect(propertyReads).toEqual([['n1', 'n2', 'n3']]);
    expect(headers(m)).toContain('stage');
    expect(cellOf(m, 'Node 1', 'stage')).toBe('seed');
    expect(cellOf(m, 'Node 2', 'stage')).toBe('');
    expect(cellOf(m, 'Node 3', 'stage')).toBe('');
    // A second column needs no second read: the whole record is already here.
    await choose(m, 'name');
    expect(propertyReads).toHaveLength(1);
    expect(cellOf(m, 'Node 2', 'name')).toBe('Beta Co');
  });

  it('offers the chosen collection\'s declared fields, every declared field with none chosen, and never a data path', async () => {
    const m = await mount();
    expect(choices(m)).toEqual(['name', 'region', 'stage']);
    await pickType(m, 'competitor');
    expect(choices(m)).toEqual(['name', 'stage']);
    expect(choices(m)).not.toContain('data');
  });

  it('a non-strict collection takes an undeclared field by name; a strict one offers no such box', async () => {
    const m = await mount();
    await pickType(m, 'competitor');
    const input = q(m, '[data-testid="nodes-property-add-input"]') as HTMLInputElement;
    expect(input).toBeTruthy();
    input.value = 'extra';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    (q(m, '[data-testid="nodes-property-add"]') as HTMLButtonElement).click();
    await settle();
    expect(headers(m)).toContain('extra');
    expect(cellOf(m, 'Node 1', 'extra')).toBe('x1');
    await pickType(m, 'vendor');
    expect(q(m, '[data-testid="nodes-property-add-input"]')).toBeNull();
  });

  it('switching to a strict collection drops the columns it does not declare', async () => {
    const m = await mount();
    await pickType(m, 'competitor');
    await choose(m, 'stage');
    expect(headers(m)).toContain('stage');
    await pickType(m, 'vendor');
    expect(headers(m)).not.toContain('stage');
  });

  it('a memory with no schema takes the object type as text (Enter applies it) and any field by name', async () => {
    const m = await mount(null);
    expect(q(m, 'select[data-testid="nodes-object-type"]')).toBeNull();
    const typeBox = q(m, '[data-testid="nodes-object-type-input"]') as HTMLInputElement;
    expect(typeBox).toBeTruthy();
    typeBox.value = 'lead';
    typeBox.dispatchEvent(new Event('input', { bubbles: true }));
    typeBox.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await settle();
    expect(pages.at(-1)).toBe('page?offset=0&objectType=lead');
    expect(choices(m)).toEqual([]);
    expect(q(m, '[data-testid="nodes-property-add-input"]')).toBeTruthy();
  });
});
