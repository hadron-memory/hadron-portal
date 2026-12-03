import { afterEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import SchemaBuilder from './SchemaBuilder.svelte';
import { mountComponent, type Mounted } from '$lib/test/mountComponent';
import { controlledProps } from '$lib/test/controlledProps.svelte';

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
  const { props, emitted } = controlledProps(value);
  mounted = mountComponent(SchemaBuilder as never, props as never) as Mounted<Record<string, unknown>>;
  return { root: mounted.target, emitted, props };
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

  // #2872: typing alone must commit, so Save is enabled without a blur.
  it('commits enum values on input, without a blur', () => {
    const { root, emitted } = setup(base);
    const area = root.querySelector<HTMLTextAreaElement>('textarea[aria-label="Allowed values of stage"]')!;
    area.value = 'seed\nseries-a';
    fire(area, 'input');
    expect(emitted).toHaveLength(1);
    expect(JSON.parse(emitted[0]).objectTypes.competitor.fields.stage.values).toEqual(['seed', 'series-a']);
  });

  it('does not rewrite the textarea while typing: a fresh line for the next value survives', () => {
    const { root } = setup(base);
    const area = root.querySelector<HTMLTextAreaElement>('textarea[aria-label="Allowed values of stage"]')!;
    area.value = 'seed\n';
    fire(area, 'input');
    expect(area.value).toBe('seed\n');
    area.value = 'seed\n\nseries-a  ';
    fire(area, 'input');
    expect(area.value).toBe('seed\n\nseries-a  ');
  });

  it('after blur the textarea shows the committed, normalised values', () => {
    const { root } = setup(base);
    const area = root.querySelector<HTMLTextAreaElement>('textarea[aria-label="Allowed values of stage"]')!;
    area.value = 'seed\n\n series-a \n';
    fire(area, 'input');
    fire(area, 'blur');
    expect(area.value).toBe('seed\nseries-a');
  });

  // #2916 review: a draft left behind without a blur must not outlive the
  // values it was typed for.
  it('a field removed without a blur and restored shows the restored values, not the old draft', () => {
    const { root, props } = setup(base);
    const area = () => root.querySelector<HTMLTextAreaElement>('textarea[aria-label="Allowed values of stage"]')!;
    area().value = 'old\n';
    fire(area(), 'input');
    root.querySelector<HTMLButtonElement>('button[aria-label="Remove field stage"]')!.click();
    flushSync();
    props.value = base;
    flushSync();
    expect(area().value).toBe('seed');
  });

  it('an outside change to the values mid-edit replaces the draft', () => {
    const { root, props } = setup(base);
    const area = root.querySelector<HTMLTextAreaElement>('textarea[aria-label="Allowed values of stage"]')!;
    area.value = 'typed\n';
    fire(area, 'input');
    props.value = base;
    flushSync();
    expect(area.value).toBe('seed');
  });

  it('adds a field and a collection, and the edits accumulate', () => {
    const { root, emitted, props } = setup(base);
    const add = (label: string, name: string, button: string) => {
      const input = root.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
      input.value = name;
      fire(input, 'input');
      [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === button)!.click();
      flushSync();
    };
    add('Field name', 'website', 'Add field');
    add('Collection name', 'person', 'Add collection');
    const json = JSON.parse(props.value);
    // Both edits are in the final text: the second was applied on top of the first.
    expect(json.objectTypes.competitor.fields.website).toEqual({ type: 'text' });
    expect(json.objectTypes.person).toEqual({ fields: {} });
    expect(emitted).toHaveLength(2);
    // And the DOM shows both.
    expect([...root.querySelectorAll('h3')].map((h) => h.textContent)).toEqual(['competitor', 'person']);
    expect(root.textContent).toContain('website');
  });

  it('refuses a bad or duplicate name without emitting or clearing the input', () => {
    const { root, emitted } = setup(base);
    const input = root.querySelector<HTMLInputElement>('input[aria-label="Field name"]')!;
    input.value = 'name';
    fire(input, 'input');
    [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Add field')!.click();
    flushSync();
    expect(emitted).toEqual([]);
    expect(root.querySelector('[role=alert]')?.textContent).toContain('already used');
    const coll = root.querySelector<HTMLInputElement>('input[aria-label="Collection name"]')!;
    coll.value = 'has space';
    fire(coll, 'input');
    [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Add collection')!.click();
    flushSync();
    expect(emitted).toEqual([]);
    expect(input.value).toBe('name');
    expect(coll.value).toBe('has space');
    expect(coll.getAttribute('aria-invalid')).toBe('true');
    expect([...root.querySelectorAll('[role=alert]')].map((a) => a.textContent)).toHaveLength(2);
  });

  it('removing a collection drops its field draft, so a same-named collection starts clean', () => {
    const { root, props } = setup(base);
    const input = root.querySelector<HTMLInputElement>('input[aria-label="Field name"]')!;
    input.value = 'bad name';
    fire(input, 'input');
    [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Add field')!.click();
    flushSync();
    expect(root.querySelector('[role=alert]')).not.toBeNull();
    root.querySelector<HTMLButtonElement>('button[aria-label="Remove collection competitor"]')!.click();
    flushSync();
    props.value = base;
    flushSync();
    const again = root.querySelector<HTMLInputElement>('input[aria-label="Field name"]')!;
    expect(again.value).toBe('');
    expect(root.querySelector('[role=alert]')).toBeNull();
  });

  it('values the line editor cannot hold exactly are not editable there, and nothing is rewritten', () => {
    const tricky = text({ objectTypes: { a: { fields: { x: { type: 'enum', values: ['a\nb', ' pad '] } } } } });
    const { root, emitted } = setup(tricky);
    expect(root.querySelector('textarea[aria-label="Allowed values of x"]')).toBeNull();
    expect(root.textContent).toContain('Advanced JSON');
    expect(emitted).toEqual([]);
  });

  it('editing one enum entry keeps the others exactly', () => {
    const { root, emitted } = setup(text({ objectTypes: { a: { fields: { x: { type: 'enum', values: ['one', 'two'] } } } } }));
    const area = root.querySelector<HTMLTextAreaElement>('textarea[aria-label="Allowed values of x"]')!;
    area.value = 'one\nthree';
    fire(area, 'change');
    expect(JSON.parse(emitted[0]).objectTypes.a.fields.x.values).toEqual(['one', 'three']);
  });

  it('removes a field, then a collection, each on top of the last', () => {
    const { root, emitted, props } = setup(base);
    root.querySelector<HTMLButtonElement>('button[aria-label="Remove field name"]')!.click();
    flushSync();
    expect(Object.keys(JSON.parse(props.value).objectTypes.competitor.fields)).toEqual(['stage']);
    expect(root.querySelector('button[aria-label="Remove field name"]')).toBeNull();
    root.querySelector<HTMLButtonElement>('button[aria-label="Remove collection competitor"]')!.click();
    flushSync();
    expect(props.value).toBe('');
    expect(emitted).toHaveLength(2);
    expect(root.textContent).toContain('No collections yet.');
  });

  it('a collection and field named __proto__ are added and shown, not swallowed', () => {
    const { root, props } = setup('');
    const add = (label: string, name: string, button: string) => {
      const input = root.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
      input.value = name;
      fire(input, 'input');
      [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === button)!.click();
      flushSync();
    };
    add('Collection name', '__proto__', 'Add collection');
    add('Field name', '__proto__', 'Add field');
    const parsed = JSON.parse(props.value);
    expect(Object.keys(parsed.objectTypes)).toEqual(['__proto__']);
    expect(Object.keys(parsed.objectTypes['__proto__'].fields)).toEqual(['__proto__']);
    expect(root.querySelector('h3')?.textContent).toBe('__proto__');
    expect((root.querySelector('input[aria-label="Collection name"]') as HTMLInputElement).value).toBe('');
  });

  it('shows an unsupported field type as itself and keeps it selected', () => {
    const { root } = setup(text({ objectTypes: { a: { fields: { x: { type: 'blob' } } } } }));
    expect(root.querySelector<HTMLSelectElement>('select[aria-label="Type of x"]')!.value).toBe('blob');
  });

  it('text with a non-string enum value is left to the JSON view without throwing', () => {
    const { root } = setup('{"objectTypes":{"a":{"fields":{"x":{"type":"text","values":[{"toString":null}]}}}}}');
    expect(root.textContent).toContain('not a schema the form can show');
  });

  it('enum labels focus their own textarea even when names collide once joined', () => {
    const { root } = setup(text({ objectTypes: { 'a-b': { fields: { c: { type: 'enum', values: [] } } }, a: { fields: { 'b-c': { type: 'enum', values: [] } } } } }));
    const areas = [...root.querySelectorAll('textarea')];
    expect(areas).toHaveLength(2);
    for (const area of areas) expect(area.closest('label')).not.toBeNull();
    // Wrapped in their labels, so no id is needed and none can collide.
    const ids = areas.map((a) => a.id).filter(Boolean);
    expect(new Set(ids).size).toBe(ids.length);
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
