/**
 * portal#2910: a comparison type read from a declaration resets once the path or the column no longer
 * has one; a type the reader chose stays.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, type Mounted } from '$lib/test/mountComponent';
import PropertySortFields from './PropertySortFields.svelte';

const COLLECTIONS = [{ fields: { funding: { type: 'number' }, stage: { type: 'enum', values: ['a'] } } }] as never;
let mounted: Mounted<Record<string, unknown>> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

function mount() {
  mounted = mountComponent(PropertySortFields as never, { collections: COLLECTIONS, value: null, onapply: () => {} } as never) as Mounted<Record<string, unknown>>;
  const root = mounted.target;
  const control = <T extends HTMLElement>(id: string) => root.querySelector(`[data-testid="${id}"]`) as T;
  const set = (id: string, value: string) => {
    const el = control<HTMLInputElement | HTMLSelectElement>(id);
    el.value = value;
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    flushSync();
  };
  return { as: () => control<HTMLSelectElement>('property-sort-as').value, set };
}

describe('an inferred comparison type (#2910)', () => {
  it('reads number for a declared number, then resets to text on the data column', () => {
    const f = mount();
    f.set('property-sort-path', 'funding');
    expect(f.as()).toBe('number');
    f.set('property-sort-field', 'data');
    expect(f.as()).toBe('text');
  });

  it('resets to text when the path becomes undeclared under properties', () => {
    const f = mount();
    f.set('property-sort-path', 'funding');
    expect(f.as()).toBe('number');
    f.set('property-sort-path', 'unknown');
    expect(f.as()).toBe('text');
  });

  it('an explicitly chosen type survives a switch to data and to an undeclared path', () => {
    const f = mount();
    f.set('property-sort-as', 'datetime');
    f.set('property-sort-path', 'unknown');
    expect(f.as()).toBe('datetime');
    f.set('property-sort-field', 'data');
    expect(f.as()).toBe('datetime');
  });

  it('a declaration read again still gives its type while the type is not explicit', () => {
    const f = mount();
    f.set('property-sort-path', 'funding');
    f.set('property-sort-field', 'data');
    f.set('property-sort-field', 'properties');
    expect(f.as()).toBe('number');
    f.set('property-sort-path', 'stage');
    expect(f.as()).toBe('text');
  });
});
