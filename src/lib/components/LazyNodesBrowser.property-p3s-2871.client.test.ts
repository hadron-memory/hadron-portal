/**
 * portal#2871: the deferred P3s of the Nodes tab's property columns (#2866):
 * an undeclared active object type, the properties loader across a criteria
 * change, control characters in an added field name, columns named after
 * inherited keys, and the test gaps the blind seat listed.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, wait, type Mounted } from '$lib/test/mountComponent';
import { viewRecordsKey } from '$lib/table/localStorageViewStore';
import { nodesListKey } from '$lib/nodes-tab-views';
import LazyNodesBrowser from './LazyNodesBrowser.svelte';

const MEM = 'mem-1';
const VIEWER = 'u1';
const node = (i: number) => ({
  id: `n${i}`, loc: `a:n${i}`, name: `Node ${i}`, description: null, nodeType: 'info', tags: [], memoryId: MEM,
  memory: { id: MEM, urn: 'hrn:mem:acme.com:m', name: 'M' },
});
const SCHEMA = {
  objectTypes: {
    competitor: { fields: { stage: { type: 'text' } } },
    vendor: { strict: true, fields: { region: { type: 'text' } } },
  },
};

let pages: string[];
let propertyReads: string[][];
let failProperties: boolean;
/** portal#2886: when set, each properties read waits for its release, in call order. */
let gateProperties: boolean;
let releases: Array<() => void>;
/** The raw JSON of each node's properties: parsed per read, so `__proto__` arrives as an own key, as over the wire. */
let properties: Record<string, string>;

beforeEach(() => {
  pages = [];
  propertyReads = [];
  failProperties = false;
  gateProperties = false;
  releases = [];
  properties = { n1: '{"stage":"seed"}', n2: '{}' };
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url === '/api/nodes/properties') {
      const { refs } = JSON.parse(String(init?.body)) as { refs: string[] };
      propertyReads.push(refs);
      if (gateProperties) await new Promise<void>((r) => releases.push(r));
      if (failProperties) return new Response('{}', { status: 500 });
      const rows = refs.map((id) => `{"id":${JSON.stringify(id)},"properties":${properties[id] ?? 'null'}}`);
      return new Response(`{"rows":[${rows.join(',')}],"unavailable":[],"omitted":[]}`, { status: 200 });
    }
    pages.push(url.replace(/^.*\/nodes\//, ''));
    return new Response(JSON.stringify({ rows: [node(1), node(2)], hasMore: false }), { status: 200 });
  });
  window.localStorage.clear();
});

type M = Mounted<Record<string, unknown>>;
const mounted: M[] = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  vi.unstubAllGlobals();
});

const settle = async () => { await wait(5); flushSync(); await wait(5); flushSync(); };
async function mount(props: Record<string, unknown> = {}) {
  const m = mountComponent(LazyNodesBrowser as never, { memoryId: MEM, schema: SCHEMA, ...props } as never) as M;
  mounted.push(m);
  await settle();
  return m;
}
const q = <T extends Element = HTMLElement>(m: M, sel: string) => m.target.querySelector<T>(sel);
const typeSelect = (m: M) => q<HTMLSelectElement>(m, '[data-testid="nodes-object-type"]')!;
const pickType = async (m: M, value: string) => {
  typeSelect(m).value = value;
  typeSelect(m).dispatchEvent(new Event('change', { bubbles: true }));
  await settle();
};
const choose = async (m: M, field: string) => {
  const box = [...m.target.querySelectorAll<HTMLInputElement>('[data-testid="nodes-property-column"]')].find((c) => c.value === field);
  expect(box, `no column choice ${field}`).toBeTruthy();
  box!.click();
  await settle();
};
const addInput = (m: M) => q<HTMLInputElement>(m, '[data-testid="nodes-property-add-input"]')!;
const typeField = (m: M, value: string) => {
  addInput(m).value = value;
  addInput(m).dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
};
const addField = async (m: M, value: string) => {
  typeField(m, value);
  q<HTMLButtonElement>(m, '[data-testid="nodes-property-add"]')!.click();
  await settle();
};
const cellOf = (m: M, name: string, field: string) => {
  const row = [...m.target.querySelectorAll('tr')].find((r) => r.textContent?.includes(name));
  return row?.querySelector(`[data-property-column="${field}"]`)?.textContent?.trim() ?? null;
};
const headers = (m: M) => [...m.target.querySelectorAll('th')].map((th) => th.textContent?.trim());
const banner = (m: M) => q(m, '[data-testid="nodes-property-status"]')!.textContent?.trim() ?? '';
const retryButton = (m: M) => q<HTMLButtonElement>(m, '[data-testid="nodes-property-status"] button');
const searchFor = async (m: M, text: string) => {
  const box = q<HTMLInputElement>(m, '[data-testid="nodes-search"]')!;
  box.value = text;
  box.dispatchEvent(new Event('input', { bubbles: true }));
  box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await settle();
};
const filtersView = (objectType: string) => ({ sorting: [], columnFilters: [{ id: 'objectType', value: objectType }] });
const seedViews = (views: Array<{ id: string; name: string; isDefault: boolean; objectType: string }>) =>
  window.localStorage.setItem(
    viewRecordsKey(nodesListKey(VIEWER, MEM)),
    JSON.stringify(views.map((v) => ({ id: v.id, name: v.name, isDefault: v.isDefault, createdAt: 't', updatedAt: 't', view: filtersView(v.objectType) }))),
  );

describe('item 1: a stored view naming an undeclared object type', () => {
  const mountWithStored = async (objectType: string) => {
    seedViews([{ id: 'v1', name: 'Stored', isDefault: true, objectType }]);
    return mount({ viewerId: VIEWER });
  };
  const optionValues = (m: M) => [...typeSelect(m).options].map((o) => o.value);

  for (const stored of ['retired', 'constructor']) {
    it(`shows "${stored}" as the selected option, marked, and the list stays narrowed`, async () => {
      const m = await mountWithStored(stored);
      expect(pages).toEqual([`page?offset=0&objectType=${stored}`]);
      expect(typeSelect(m).value).toBe(stored);
      expect(typeSelect(m).selectedOptions[0].textContent?.trim()).toBe(`${stored} (not declared by the schema)`);
      expect(optionValues(m)).toEqual(['', 'competitor', 'vendor', stored]);
    });
  }

  it('choosing a declared type drops the extra option', async () => {
    const m = await mountWithStored('retired');
    await pickType(m, 'competitor');
    expect(optionValues(m)).toEqual(['', 'competitor', 'vendor']);
    expect(typeSelect(m).value).toBe('competitor');
  });

  it('clearing the choice drops the extra option', async () => {
    const m = await mountWithStored('retired');
    await pickType(m, '');
    expect(optionValues(m)).toEqual(['', 'competitor', 'vendor']);
    expect(typeSelect(m).value).toBe('');
  });

  it('a declared stored type adds no option', async () => {
    const m = await mountWithStored('vendor');
    expect(optionValues(m)).toEqual(['', 'competitor', 'vendor']);
  });
});

describe('item 2: a failed property read does not carry into the next search', () => {
  for (const [path, props] of [['without saved views', {}], ['with the saved-views strip', { viewerId: VIEWER }]] as const) {
    it(`${path}: the banner goes and the new rows are read again`, async () => {
      const m = await mount(props);
      failProperties = true;
      await choose(m, 'stage');
      expect(banner(m)).toContain("couldn't be loaded");
      failProperties = false;
      propertyReads = [];
      await searchFor(m, 'node');
      expect(banner(m)).toBe('');
      expect(retryButton(m)).toBeNull();
      expect(propertyReads).toEqual([['n1', 'n2']]);
      expect(cellOf(m, 'Node 1', 'stage')).toBe('seed');
    });
  }

  it('a submit that changes nothing keeps the banner and its Retry', async () => {
    const m = await mount();
    await searchFor(m, 'node');
    failProperties = true;
    await choose(m, 'stage');
    await searchFor(m, 'node');
    expect(retryButton(m)).toBeTruthy();
  });
});

describe('item 4: a field added by name with a control character', () => {
  const alert = (m: M) => q(m, '[data-testid="nodes-property-add-refused"]')!;

  it('is refused by Add and by Enter, stays typed beside the reason, and adds no column', async () => {
    const m = await mount();
    expect(alert(m).getAttribute('role')).toBe('alert');
    expect(alert(m).textContent?.trim()).toBe('');
    const region = alert(m);
    await addField(m, 'bad\tname');
    expect(region.textContent).toBe('A field name cannot contain a tab or other control character.');
    expect(addInput(m).value).toBe('bad\tname');
    expect(addInput(m).getAttribute('aria-invalid')).toBe('true');
    expect(addInput(m).getAttribute('aria-describedby')).toBe(region.id);
    expect(headers(m)).not.toContain('bad\tname');
    expect(propertyReads).toEqual([]);

    typeField(m, 'bad\u0007name');
    expect(region.textContent?.trim()).toBe('');
    addInput(m).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await settle();
    expect(region.textContent).toBe('A field name cannot contain a tab or other control character.');
    expect(propertyReads).toEqual([]);
  });

  it('typing a clean name clears the reason and adds the column', async () => {
    const m = await mount();
    await addField(m, 'bad\u007fname');
    expect(alert(m).textContent).toContain('A field name cannot contain a tab or other control character.');
    expect(headers(m)).not.toContain('bad\u007fname');
    expect(propertyReads).toEqual([]);
    await addField(m, 'good');
    expect(alert(m).textContent?.trim()).toBe('');
    expect(addInput(m).getAttribute('aria-invalid')).toBeNull();
    expect(headers(m)).toContain('good');
  });

  it('a strict collection, which has no add box, shows no leftover reason', async () => {
    const m = await mount();
    await addField(m, 'bad\tname');
    await pickType(m, 'vendor');
    expect(alert(m).textContent?.trim()).toBe('');
    await pickType(m, 'competitor');
    expect(alert(m).textContent?.trim()).toBe('');
  });
});

describe('item 7: a column named after an inherited key', () => {
  for (const field of ['__proto__', 'constructor']) {
    it(`"${field}" is blank on a row without it and shows the value on a row with it`, async () => {
      properties = { n1: `{${JSON.stringify(field)}:"own value"}`, n2: '{}' };
      const m = await mount();
      await addField(m, field);
      expect(cellOf(m, 'Node 1', field)).toBe('own value');
      expect(cellOf(m, 'Node 2', field)).toBe('');
    });
  }
});

describe('item 6: gaps the blind seat listed', () => {
  it('turning off the last property column stops future reads', async () => {
    const m = await mount();
    await choose(m, 'stage');
    expect(propertyReads).toHaveLength(1);
    await choose(m, 'stage');
    await searchFor(m, 'node');
    expect(headers(m)).not.toContain('stage');
    expect(propertyReads).toHaveLength(1);
  });

  it('Retry reads the failed ids again, shows the values and removes the banner', async () => {
    const m = await mount();
    failProperties = true;
    await choose(m, 'stage');
    expect(banner(m)).toContain('2 nodes');
    failProperties = false;
    retryButton(m)!.click();
    await settle();
    expect(propertyReads).toEqual([['n1', 'n2'], ['n1', 'n2']]);
    expect(cellOf(m, 'Node 1', 'stage')).toBe('seed');
    expect(banner(m)).toBe('');
  });

  it('applying a saved view of a strict collection drops the columns it does not declare', async () => {
    seedViews([{ id: 'v1', name: 'Vendors', isDefault: false, objectType: 'vendor' }]);
    const m = await mount({ viewerId: VIEWER });
    await choose(m, 'stage');
    expect(headers(m)).toContain('stage');
    q<HTMLButtonElement>(m, '[data-testid="view-tabs-strip"] button[title="Vendors"]')!.click();
    await settle();
    expect(pages.at(-1)).toBe('page?offset=0&objectType=vendor');
    expect(headers(m)).not.toContain('stage');
  });
});

describe('portal#2886 item 1: the field-name reason sits right after the add row', () => {
  it('follows the add input row and precedes the help text', async () => {
    const m = await mount();
    const region = q(m, '[data-testid="nodes-property-add-refused"]')!;
    expect(region.previousElementSibling?.contains(addInput(m))).toBe(true);
    expect(region.nextElementSibling?.textContent).toContain('Values come from the node properties');
  });

  it('stays mounted without an add box', async () => {
    const m = await mount();
    await pickType(m, 'vendor');
    expect(q(m, '[data-testid="nodes-property-add-refused"]')).toBeTruthy();
    expect(addInput(m)).toBeNull();
  });
});

describe('portal#2886 item 2: the refusal reasons name a tab', () => {
  it('the field name, tag and object type reasons read literally', async () => {
    const m = await mount();
    await addField(m, 'bad\tname');
    expect(q(m, '[data-testid="nodes-property-add-refused"]')!.textContent).toBe('A field name cannot contain a tab or other control character.');
    const tag = q<HTMLInputElement>(m, '[data-testid="nodes-tag-input"]')!;
    tag.value = 'bad\ttag';
    tag.dispatchEvent(new Event('input', { bubbles: true }));
    tag.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await settle();
    expect(q(m, '[data-testid="nodes-tag-refused"]')!.textContent).toBe('A tag cannot contain a tab or other control character, or be longer than 100 characters.');
  });

  it('the object type reason reads literally', async () => {
    const m = await mount({ schema: null });
    const box = q<HTMLInputElement>(m, '[data-testid="nodes-object-type-input"]')!;
    box.value = 'bad\ttype';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await settle();
    expect(q(m, '[data-testid="nodes-object-type-refused"]')!.textContent).toBe('An object type cannot contain a tab or other control character, or be longer than 100 characters.');
  });
});

describe('portal#2886 item 4: a stale batch leaves the loading text alone', () => {
  it('keeps "Loading property values…" while a newer batch is pending', async () => {
    const m = await mount();
    gateProperties = true;
    await choose(m, 'stage');
    expect(banner(m)).toContain('Loading property values');
    await searchFor(m, 'node');
    expect(releases.length).toBeGreaterThanOrEqual(2);
    releases[0]();
    await settle();
    expect(banner(m)).toContain('Loading property values');
    while (releases.length) releases.shift()!();
    await settle();
    expect(banner(m)).not.toContain('Loading property values');
  });
});
