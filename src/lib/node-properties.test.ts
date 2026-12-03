// portal#2838: property columns in the node list. The cell wording and the
// column choices, pure and DOM-free.
import { describe, expect, it } from 'vitest';
import { propertyCellText, propertyColumnChoices, propertyColumnId } from './node-properties';
import type { MemorySchema } from '$lib/schema/memory-schema';

const schema: MemorySchema = {
  objectTypes: {
    competitor: { fields: { stage: { type: 'enum', values: ['seed', 'a'] }, name: { type: 'text', required: true } } },
    vendor: { strict: true, fields: { region: { type: 'text' }, name: { type: 'text' } } },
  },
};

describe('propertyCellText (#2838)', () => {
  it('a missing or null value is blank (acceptance 3)', () => {
    expect(propertyCellText(undefined)).toBe('');
    expect(propertyCellText(null)).toBe('');
  });

  it('shows scalars as text, keeping 0, false and the empty string as themselves', () => {
    expect(propertyCellText('seed')).toBe('seed');
    expect(propertyCellText(0)).toBe('0');
    expect(propertyCellText(12.5)).toBe('12.5');
    expect(propertyCellText(false)).toBe('false');
    expect(propertyCellText('')).toBe('');
  });

  it('shows an object or array as compact JSON', () => {
    expect(propertyCellText({ a: 1 })).toBe('{"a":1}');
    expect(propertyCellText([1, 'x'])).toBe('[1,"x"]');
  });
});

describe('propertyColumnChoices (#2838 gate: where the choices come from)', () => {
  it('a chosen declared collection offers its declared fields, sorted', () => {
    expect(propertyColumnChoices(schema, 'competitor').declared).toEqual(['name', 'stage']);
  });

  it('a non-strict collection also takes an undeclared field by name', () => {
    expect(propertyColumnChoices(schema, 'competitor').canAdd).toBe(true);
  });

  it('a strict collection carries only declared keys, so there is nothing to add by name', () => {
    expect(propertyColumnChoices(schema, 'vendor')).toEqual({ declared: ['name', 'region'], canAdd: false });
  });

  it('no collection chosen: every declared field once, and add by name', () => {
    expect(propertyColumnChoices(schema, '')).toEqual({ declared: ['name', 'region', 'stage'], canAdd: true });
  });

  it('a memory with no schema declares nothing and takes any field by name', () => {
    expect(propertyColumnChoices(null, '')).toEqual({ declared: [], canAdd: true });
    expect(propertyColumnChoices(null, 'competitor')).toEqual({ declared: [], canAdd: true });
  });

  it('an undeclared collection name declares nothing and takes any field by name', () => {
    expect(propertyColumnChoices(schema, 'other')).toEqual({ declared: [], canAdd: true });
  });
});

describe('propertyColumnId (#2838)', () => {
  it('namespaces a field so it cannot collide with a built-in column id', () => {
    expect(propertyColumnId('name')).not.toBe('name');
    expect(propertyColumnId('description')).not.toBe('description');
    expect(propertyColumnId('stage')).toBe(propertyColumnId('stage'));
  });
});

import { keepPropertyColumns } from './node-properties';
describe('keepPropertyColumns (#2838: a new object type re-scopes the chosen columns)', () => {
  it('a collection that takes undeclared fields keeps every chosen column', () => {
    expect(keepPropertyColumns(['stage', 'extra'], { declared: ['stage'], canAdd: true })).toEqual(['stage', 'extra']);
  });
  it('a strict collection keeps only the chosen columns it declares', () => {
    expect(keepPropertyColumns(['stage', 'region', 'extra'], { declared: ['name', 'region'], canAdd: false })).toEqual(['region']);
  });
});

// portal#2871: an object type named like an inherited key is undeclared, never a collection.
describe('a type named after an inherited key (#2871)', () => {
  for (const type of ['constructor', '__proto__', 'toString']) {
    it(`"${type}" offers no declared field and allows one by name`, () => {
      expect(propertyColumnChoices({ objectTypes: { competitor: { fields: { stage: { type: 'text' } } } } }, type)).toEqual({ declared: [], canAdd: true });
    });
  }
});
