import { describe, expect, it } from 'vitest';
import { parseMemorySchema } from './memory-schema';
import {
  addField,
  addObjectType,
  canBuild,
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

  it('an untouched round trip is byte-identical', () => {
    // A no-op edit re-serialises; it must not reformat what the user has.
    expect(setRequired(base, 'competitor', 'name', true)).toBe(base);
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
  it('canBuild is false for text it cannot model, and every edit leaves that text alone', () => {
    for (const bad of ['{', '[]', '"x"', '{"objectTypes":[]}', '{"objectTypes":{"a":1}}', '{"objectTypes":{"a":{"fields":{"x":1}}}}']) {
      expect(canBuild(bad)).toBe(false);
      expect(readBuilderModel(bad)).toBeNull();
      expect(addObjectType(bad, 'a')).toBe(bad);
      expect(setRequired(bad, 'a', 'x', true)).toBe(bad);
    }
  });

  it('empty text is an empty schema the form can start from', () => {
    expect(canBuild('')).toBe(true);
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
            { name: 'name', type: 'text', required: true, values: [] },
            { name: 'stage', type: 'enum', required: false, values: ['seed', 'series-a'] },
          ],
        },
      ],
    });
  });

  it('one value per line, trimmed, blanks dropped, commas kept', () => {
    expect(parseEnumValues(' a, b \n\n c ')).toEqual(['a, b', 'c']);
  });
});

describe('a prototype-named key is data, not a lookup', () => {
  it('does not treat inherited properties as existing collections', () => {
    expect(JSON.parse(addObjectType('', 'constructor')).objectTypes).toHaveProperty('constructor');
  });
});
