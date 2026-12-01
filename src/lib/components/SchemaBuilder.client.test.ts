import { afterEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import SchemaBuilder from './SchemaBuilder.svelte';
import { mountComponent, type Mounted } from '$lib/test/mountComponent';

// #2836: the builder is a controlled view over the schema text. These tests
// drive the real DOM and assert on what `onchange` receives, which is exactly
// what the page writes into the form field that gets saved.

const text = (v: unknown) => JSON.stringify(v, null, 2);
const base = text({
  objectTypes: {
    competitor: {
      strict: true,
      fields: { name: { type: 'text', required: true }, stage: { type: 'enum', values: ['seed'] } },
    },
  },
});

let mounted: Mounted<Record<string, unknown>> | null = null;
afterEach(() => {
  mounted?.unmount();
  mounted = null;
  document.body.innerHTML = '';
});

function setup(value: string) {
  const emitted: string[] = [];
  mounted = mountComponent(SchemaBuilder as never, { value, onchange: (n: string) => emitted.push(n) } as never) as Mounted<Record<string, unknown>>;
  return { root: mounted.target, emitted };
}

function fire(el: Element, type: string) {
  el.dispatchEvent(new Event(type, { bubbles: true }));
  flushSync();
}

describe('SchemaBuilder', () => {
  it('shows each collection, its fields, the strict flag and enum values', () => {
    const { root } = setup(base);
    expect(root.querySelector('h3')?.textContent).toBe('competitor');
    expect(root.querySelector<HTMLInputElement>('input[type=checkbox]')!.checked).toBe(true);
    expect(root.querySelector<HTMLSelectElement>('select[aria-label="Type of stage"]')!.value).toBe('enum');
    expect(root.querySelector<HTMLTextAreaElement>('textarea[aria-label="Allowed values of stage"]')!.value).toBe('seed');
    expect(root.querySelector('textarea[aria-label="Allowed values of name"]')).toBeNull();
  });

  it('emits the same text a hand-edit would for a required toggle', () => {
    const { root, emitted } = setup(base);
    const box = root.querySelector<HTMLInputElement>('input[aria-label="stage is required"]')!;
    box.checked = true;
    fire(box, 'change');
    const hand = JSON.parse(base);
    hand.objectTypes.competitor.fields.stage.required = true;
    expect(emitted).toEqual([text(hand)]);
  });

  it('commits enum values one per line on change', () => {
    const { root, emitted } = setup(base);
    const area = root.querySelector<HTMLTextAreaElement>('textarea[aria-label="Allowed values of stage"]')!;
    area.value = 'seed\nseries-a\n';
    fire(area, 'change');
    expect(JSON.parse(emitted[0]).objectTypes.competitor.fields.stage.values).toEqual(['seed', 'series-a']);
  });

  it('adds a field and a collection, and refuses a bad or duplicate name without emitting', () => {
    const { root, emitted } = setup(base);
    const add = (label: string, name: string, button: string) => {
      const input = root.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
      input.value = name;
      fire(input, 'input');
      [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === button)!.click();
      flushSync();
    };
    add('Field name', 'name', 'Add field');
    expect(emitted).toEqual([]);
    expect(root.querySelector('[role=alert]')?.textContent).toContain('already used');
    add('Collection name', 'has space', 'Add collection');
    expect(emitted).toEqual([]);
    add('Field name', 'website', 'Add field');
    expect(JSON.parse(emitted[0]).objectTypes.competitor.fields.website).toEqual({ type: 'text' });
    add('Collection name', 'person', 'Add collection');
    expect(JSON.parse(emitted[1]).objectTypes.person).toEqual({ fields: {} });
  });

  it('removes a field and a collection', () => {
    const { root, emitted } = setup(base);
    root.querySelector<HTMLButtonElement>('button[aria-label="Remove field name"]')!.click();
    root.querySelector<HTMLButtonElement>('button[aria-label="Remove collection competitor"]')!.click();
    expect(Object.keys(JSON.parse(emitted[0]).objectTypes.competitor.fields)).toEqual(['stage']);
    expect(emitted[1]).toBe('');
  });

  it('says so, and offers no controls, for text it cannot model', () => {
    const { root, emitted } = setup('{ not json');
    expect(root.textContent).toContain('not a schema the form can show');
    expect(root.querySelector('input, button, select')).toBeNull();
    expect(emitted).toEqual([]);
  });

  it('starts from empty text', () => {
    const { root } = setup('');
    expect(root.textContent).toContain('No collections yet.');
    expect(root.querySelector('input[aria-label="Collection name"]')).not.toBeNull();
  });
});
