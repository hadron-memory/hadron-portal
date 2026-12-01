import { describe, expect, it } from 'vitest';
import { parseMemorySchema } from './memory-schema';
import {
  addField,
  addObjectType,
  hasBuilderShape,
  parseEnumValues,
  readBuilderModel,
  removeField,
  removeObjectType,
  setEnumValues,
  setFieldType,
  setRequired,
  setStrict,
} from './schema-builder';

// What a hand-edit of the textarea produces: the page renders the stored
// schema with JSON.stringify(x, null, 2), so that is the reference form.
const text = (v: unknown) => JSON.stringify(v, null, 2);

const base = text({
  objectTypes: {
    competitor: {
      description: 'Rivals we track',
      strict: true,
      fields: {
        name: { type: 'text', required: true, description: 'Legal name' },
        stage: { type: 'enum', values: ['seed', 'series-a'] },
      },
    },
  },
});

describe('form edits write the same JSON as a hand-edit (#2836 acceptance 1)', () => {
  it('toggling required equals editing the JSON', () => {
    const hand = text({
      objectTypes: {
        competitor: {
          description: 'Rivals we track',
          strict: true,
          fields: {
            name: { type: 'text', required: true, description: 'Legal name' },
            stage: { type: 'enum', values: ['seed', 'series-a'], required: true },
          },
        },
      },
    });
    expect(setRequired(base, 'competitor', 'stage', true)).toBe(hand);
  });

  it('un-requiring removes the key rather than writing false', () => {
    const next = setRequired(base, 'competitor', 'name', false);
    expect(JSON.parse(next).objectTypes.competitor.fields.name).toEqual({ type: 'text', description: 'Legal name' });
  });

  it('covers enum values and the strict flag, which the spec makes part of the shape', () => {
    const withValues = setEnumValues(base, 'competitor', 'stage', ['seed', 'series-a', 'series-b']);
    expect(JSON.parse(withValues).objectTypes.competitor.fields.stage.values).toEqual(['seed', 'series-a', 'series-b']);

    const loose = setStrict(base, 'competitor', false);
    expect('strict' in JSON.parse(loose).objectTypes.competitor).toBe(false);
    const strictAgain = setStrict(loose, 'competitor', true);
    expect(JSON.parse(strictAgain).objectTypes.competitor.strict).toBe(true);
  });

  it('keeps keys the form does not edit (descriptions) and key order', () => {
    const next = setRequired(base, 'competitor', 'stage', true);
    const ot = JSON.parse(next).objectTypes.competitor;
    expect(ot.description).toBe('Rivals we track');
    expect(ot.fields.name.description).toBe('Legal name');
    expect(Object.keys(ot.fields)).toEqual(['name', 'stage']);
  });

  it('building a schema from nothing produces what parseMemorySchema accepts', () => {
    let json = '';
    json = addObjectType(json, 'competitor');
    json = addField(json, 'competitor', 'name', 'text');
    json = setRequired(json, 'competitor', 'name', true);
    json = addField(json, 'competitor', 'stage', 'enum');
    json = setEnumValues(json, 'competitor', 'stage', ['seed', 'series-a']);
    expect(json).toBe(
      text({
        objectTypes: {
          competitor: {
            fields: {
              name: { type: 'text', required: true },
              stage: { type: 'enum', values: ['seed', 'series-a'] },
            },
          },
        },
      }),
    );
    expect(() => parseMemorySchema(JSON.parse(json))).not.toThrow();
  });

  it('an edit that changes nothing returns the text exactly as typed', () => {
    // Compact, non-canonical input: a re-serialising no-op would reformat it.
    const compact = '{"objectTypes":{"a":{"fields":{"x":{"type":"text","required":true}}}}}';
    expect(setRequired(compact, 'a', 'x', true)).toBe(compact);
    expect(setStrict(compact, 'a', false)).toBe(compact);
    // A real edit does reformat, to the canonical two-space form.
    expect(setRequired(compact, 'a', 'x', false)).toBe(text({ objectTypes: { a: { fields: { x: { type: 'text' } } } } }));
  });
});

describe('type changes', () => {
  it('leaving enum drops values; entering enum adds an empty list the validator then flags', () => {
    const toText = setFieldType(base, 'competitor', 'stage', 'text');
    expect(JSON.parse(toText).objectTypes.competitor.fields.stage).toEqual({ type: 'text' });
    const back = setFieldType(toText, 'competitor', 'stage', 'enum');
    expect(JSON.parse(back).objectTypes.competitor.fields.stage).toEqual({ type: 'enum', values: [] });
    expect(() => parseMemorySchema(JSON.parse(back))).toThrow(/non-empty "values"/);
  });

  it('refuses enum values on a non-enum field', () => {
    expect(setEnumValues(base, 'competitor', 'name', ['x'])).toBe(base);
  });
});

describe('add and remove', () => {
  it('refuses a duplicate or empty name and leaves the text untouched', () => {
    expect(addObjectType(base, 'competitor')).toBe(base);
    expect(addObjectType(base, '')).toBe(base);
    expect(addField(base, 'competitor', 'name')).toBe(base);
    expect(addField(base, 'missing', 'x')).toBe(base);
  });

  it('removes a field and a collection', () => {
    expect(Object.keys(JSON.parse(removeField(base, 'competitor', 'stage')).objectTypes.competitor.fields)).toEqual(['name']);
    expect(removeObjectType(text({ objectTypes: { a: { fields: { x: { type: 'text' } } }, b: { fields: {} } } }), 'a')).toBe(
      text({ objectTypes: { b: { fields: {} } } }),
    );
  });

  it('removing the last collection clears the schema (empty text)', () => {
    expect(removeObjectType(base, 'competitor')).toBe('');
  });

  it('an unknown name is a no-op, not a rewrite', () => {
    expect(removeObjectType(base, 'nope')).toBe(base);
    expect(removeField(base, 'competitor', 'nope')).toBe(base);
  });
});

describe('what the form refuses to edit', () => {
  it('hasBuilderShape is false for text it cannot model, and every edit leaves that text alone', () => {
    for (const bad of ['{', '[]', '"x"', '{"objectTypes":[]}', '{"objectTypes":{"a":1}}', '{"objectTypes":{"a":{"fields":{"x":1}}}}']) {
      expect(hasBuilderShape(bad)).toBe(false);
      expect(readBuilderModel(bad)).toBeNull();
      expect(addObjectType(bad, 'a')).toBe(bad);
      expect(setRequired(bad, 'a', 'x', true)).toBe(bad);
    }
  });

  it('empty text is an empty schema the form can start from', () => {
    expect(hasBuilderShape('')).toBe(true);
    expect(readBuilderModel('')).toEqual({ objectTypes: [] });
  });

  it('keeps unknown top-level keys so the server, not the form, judges them', () => {
    const odd = text({ objectTypes: { a: { fields: { x: { type: 'text' } } } }, extra: 1 });
    expect(JSON.parse(setRequired(odd, 'a', 'x', true)).extra).toBe(1);
    expect(removeObjectType(odd, 'a')).not.toBe('');
  });
});

describe('readBuilderModel and parseEnumValues', () => {
  it('reads strict, required and values', () => {
    expect(readBuilderModel(base)).toEqual({
      objectTypes: [
        {
          name: 'competitor',
          strict: true,
          fields: [
            { name: 'name', type: 'text', required: true, values: [], valuesEditable: true },
            { name: 'stage', type: 'enum', required: false, values: ['seed', 'series-a'], valuesEditable: true },
          ],
        },
      ],
    });
  });

  it('one value per line, trimmed, blanks dropped, commas kept', () => {
    expect(parseEnumValues(' a, b \n\n c ')).toEqual(['a, b', 'c']);
  });
});

describe('prototype-named keys are ordinary data (blind review P2)', () => {
  for (const name of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
    it(`${name} works as a collection and as a field, and is read back`, () => {
      let json = addObjectType('', name);
      expect(Object.keys(JSON.parse(json).objectTypes)).toEqual([name]);
      json = addField(json, name, name, 'enum');
      json = setEnumValues(json, name, name, ['a']);
      json = setRequired(json, name, name, true);
      const parsed = JSON.parse(json);
      expect(Object.keys(parsed.objectTypes[name].fields)).toEqual([name]);
      expect(parsed.objectTypes[name].fields[name]).toEqual({ type: 'enum', values: ['a'], required: true });
      expect(readBuilderModel(json)!.objectTypes[0]).toMatchObject({ name, fields: [{ name, required: true, values: ['a'] }] });
      // Removing it removes exactly it.
      expect(removeField(json, name, name)).not.toContain('"required"');
      expect(removeObjectType(json, name)).toBe('');
    });
  }

  it('an inherited name is not an existing collection or field', () => {
    const json = text({ objectTypes: { a: { fields: { x: { type: 'text' } } } } });
    expect(removeObjectType(json, 'constructor')).toBe(json);
    expect(setRequired(json, 'a', 'toString', true)).toBe(json);
    expect(addObjectType(json, 'toString')).not.toBe(json);
  });

  it('a collection loaded from JSON with an own __proto__ key is editable', () => {
    const json = '{"objectTypes":{"__proto__":{"fields":{"x":{"type":"text"}}}}}';
    expect(hasBuilderShape(json)).toBe(true);
    expect(readBuilderModel(json)!.objectTypes.map((o) => o.name)).toEqual(['__proto__']);
    expect(JSON.parse(setRequired(json, '__proto__', 'x', true)).objectTypes.__proto__.fields.x.required).toBe(true);
  });
});

describe('values the form cannot represent go to the JSON view (blind review P2)', () => {
  it('a non-string value, on any field type, is not buildable and never throws', () => {
    for (const v of ['[{"toString":null}]', '[1]', '"seed"', '{}']) {
      const json = `{"objectTypes":{"a":{"fields":{"x":{"type":"text","values":${v}}}}}}`;
      expect(hasBuilderShape(json)).toBe(false);
      expect(() => readBuilderModel(json)).not.toThrow();
      expect(readBuilderModel(json)).toBeNull();
    }
  });

  it('an unsupported field type is kept as itself', () => {
    const json = text({ objectTypes: { a: { fields: { x: { type: 'blob' } } } } });
    expect(readBuilderModel(json)!.objectTypes[0].fields[0].type).toBe('blob');
    expect(setRequired(json, 'a', 'x', true)).toContain('"blob"');
  });
});

describe('lossless round trip (blind review of #2864)', () => {
  it('leaves a document with an integer beyond double precision to the JSON view', () => {
    const doc = '{"objectTypes":{"a":{"fields":{"x":{"type":"number","note":9007199254740993}}}}}';
    expect(hasBuilderShape(doc)).toBe(false);
    expect(setRequired(doc, 'a', 'x', true)).toBe(doc);
  });

  it('still edits documents whose numbers are exact', () => {
    const doc = text({ objectTypes: { a: { fields: { x: { type: 'number', note: 12345, ratio: 0.5 } } } } });
    expect(hasBuilderShape(doc)).toBe(true);
    expect(JSON.parse(setRequired(doc, 'a', 'x', true)).objectTypes.a.fields.x.note).toBe(12345);
  });

  it('ignores digits inside strings', () => {
    const doc = text({ objectTypes: { a: { description: '9007199254740993', fields: {} } } });
    expect(hasBuilderShape(doc)).toBe(true);
  });

  it('marks values the one-per-line editor cannot hold exactly', () => {
    const m = (values: string[]) =>
      readBuilderModel(text({ objectTypes: { a: { fields: { x: { type: 'enum', values } } } } }))!.objectTypes[0].fields[0].valuesEditable;
    expect(m(['a', 'b c'])).toBe(true);
    expect(m(['a\nb'])).toBe(false);
    expect(m([' pad'])).toBe(false);
    expect(m([''])).toBe(false);
  });

  it.each(['1e400', '-1e400', '1e-400', '9007199254740993', '0.30000000000000004000001', '-0'])(
    'leaves a document holding %s to the JSON view and never rewrites it',
    (n) => {
      const doc = `{"objectTypes":{"a":{"fields":{"x":{"type":"number","note":${n}}}}}}`;
      expect(hasBuilderShape(doc)).toBe(false);
      expect(setRequired(doc, 'a', 'x', true)).toBe(doc);
    },
  );

  it.each(['1.0', '1E2', '1e-7', '0.1', '12345', '-2.5e3', '0', '123456789012345678'.slice(0, 15)])(
    'still edits a document whose number %s survives the round trip',
    (n) => {
      const doc = `{"objectTypes":{"a":{"fields":{"x":{"type":"number","note":${n}}}}}}`;
      expect(hasBuilderShape(doc)).toBe(true);
    },
  );

  it('marks a value with an embedded carriage return as not line-editable', () => {
    const doc = text({ objectTypes: { a: { fields: { x: { type: 'enum', values: ['a\rb'] } } } } });
    expect(readBuilderModel(doc)!.objectTypes[0].fields[0].valuesEditable).toBe(false);
  });
});
