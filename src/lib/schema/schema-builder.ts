// Structured edits of the Memory.schema JSON text (#2836 / #618).
//
// The settings page keeps the schema as ONE string (`schemaJson`) that the
// `updateSchema` action sends to `updateMemory(schema:)`. The form builder is
// a second view over that same string: every edit below takes the current text
// and returns the next text, so "edit a field in the form" and "hand-edit the
// JSON" can only ever produce the same saved value (acceptance 1).
//
// Two rules keep that true:
//   - Edits mutate a parse of the text, so keys the builder does not model
//     (`description`, anything a newer server adds) stay exactly where they
//     were instead of being dropped on the first form edit.
//   - Output is `JSON.stringify(x, null, 2)`, the same serialisation the page
//     uses to render the stored schema, so an untouched round trip is
//     byte-identical.
//
// Validation stays where it was: `parseMemorySchema` on the client for
// field-level feedback and the server's verdict as the source of truth. The
// builder deliberately does not refuse a half-built schema (a collection with
// no fields yet): that is a valid draft, and the existing validator reports it.

import type { MemorySchemaFieldType } from './memory-schema';

export const FIELD_TYPES: readonly MemorySchemaFieldType[] = ['text', 'number', 'datetime', 'boolean', 'enum'];

type Raw = Record<string, unknown>;

export interface BuilderField {
  name: string;
  type: string;
  required: boolean;
  /** Allowed values; only meaningful for `enum`. */
  values: string[];
  /**
   * Whether the one-value-per-line editor can hold `values` exactly. False for
   * a value with a line break (LF or CR), edge whitespace or no text: editing the lines
   * would split, trim or drop it, so such a list is edited in Advanced JSON.
   */
  valuesEditable: boolean;
}

export interface BuilderObjectType {
  name: string;
  strict: boolean;
  fields: BuilderField[];
}

export interface BuilderModel {
  objectTypes: BuilderObjectType[];
}

/**
 * A number token as sign, significant digits and decimal exponent, so two
 * spellings of one value (`1.0`, `1E0`, `10e-1`) compare equal.
 */
function canonicalNumber(tok: string): string | null {
  const m = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(tok);
  if (!m) return null;
  const digits = m[2] + (m[3] ?? '');
  let point = m[2].length + Number(m[4] ?? 0);
  const lead = /^0*/.exec(digits)![0].length;
  const sig = digits.slice(lead).replace(/0+$/, '');
  point -= lead;
  return sig === '' ? `${m[1]}0` : `${m[1]}${sig}e${point}`;
}

/**
 * True when every number in the text survives `JSON.parse` + `JSON.stringify`
 * with the same value. A form edit reserialises the whole document, so an
 * untouched number that does not (an integer past double precision, `1e400`
 * which becomes `null`, `1e-400` which becomes `0`, `-0`) would be silently
 * rewritten. The check is exact: the token and its re-serialised form must
 * denote the same digits and exponent.
 */
function numbersAreLossless(json: string): boolean {
  const bare = json.replace(/"(?:[^"\\]|\\.)*"/g, '""');
  for (const tok of bare.match(/-?\d[\d.eE+-]*/g) ?? []) {
    const n = Number(tok);
    if (!Number.isFinite(n)) return false;
    if (canonicalNumber(tok) !== canonicalNumber(JSON.stringify(n))) return false;
  }
  return true;
}

function isPlain(v: unknown): v is Raw {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Parse the editor text into a mutable tree, or null when the form cannot
 * represent it (not JSON, or not the `{ objectTypes: { name: { fields } } }`
 * shape). Empty text is an empty schema. Null means "use the JSON view".
 */
function parseRaw(json: string): Raw | null {
  const trimmed = json.trim();
  if (trimmed === '') return { objectTypes: {} };
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return null;
  }
  if (!isPlain(parsed) || !isPlain(parsed.objectTypes)) return null;
  if (!numbersAreLossless(trimmed)) return null;
  for (const ot of Object.values(parsed.objectTypes)) {
    if (!isPlain(ot) || !isPlain(ot.fields)) return null;
    for (const f of Object.values(ot.fields)) {
      if (!isPlain(f)) return null;
      // A `values` entry that is not a string cannot be shown or edited as a
      // line of text; leave such a schema to the JSON view (and the validator)
      // rather than coercing it or throwing while rendering.
      if (f.values !== undefined && !(Array.isArray(f.values) && f.values.every((v) => typeof v === 'string'))) return null;
    }
  }
  return parsed;
}

function serialize(raw: Raw): string {
  const types = raw.objectTypes as Raw;
  // Removing the last collection clears the schema: the page already treats an
  // empty editor as "clear" and asks for confirmation before saving it.
  if (Object.keys(types).length === 0 && Object.keys(raw).length === 1) return '';
  return JSON.stringify(raw, null, 2);
}

/**
 * Whether the text has the container shape the form can edit. It does not
 * check field types: an unsupported `type` is shown as itself and left alone.
 * False sends the user to the JSON view.
 */
export function hasBuilderShape(json: string): boolean {
  return parseRaw(json) !== null;
}

/** The form's view of the text, or null when {@link hasBuilderShape} is false. */
export function readBuilderModel(json: string): BuilderModel | null {
  const raw = parseRaw(json);
  if (!raw) return null;
  return {
    objectTypes: Object.entries(raw.objectTypes as Raw).map(([name, ot]) => {
      const o = ot as Raw;
      return {
        name,
        strict: o.strict === true,
        fields: Object.entries(o.fields as Raw).map(([fname, f]) => {
          const field = f as Raw;
          return {
            name: fname,
            type: typeof field.type === 'string' ? field.type : '',
            required: field.required === true,
            values: Array.isArray(field.values) ? (field.values as string[]) : [],
            valuesEditable: !Array.isArray(field.values) || (field.values as string[]).every((v) => v !== '' && v === v.trim() && !/[\r\n]/.test(v)),
          };
        }),
      };
    }),
  };
}

/**
 * Apply `edit` to a parse of `json`. Returns the new text, or the input text
 * untouched when the form cannot edit it or `edit` reports a no-op (false), so
 * a refused edit never rewrites what the user typed.
 */
function edit(json: string, change: (types: Raw, raw: Raw) => boolean | void): string {
  const raw = parseRaw(json);
  if (!raw) return json;
  const before = JSON.stringify(raw);
  if (change(raw.objectTypes as Raw, raw) === false) return json;
  // An edit that changes nothing (an already-set flag) hands back the text
  // exactly as typed, not a reformatted copy of it.
  if (JSON.stringify(raw) === before) return json;
  return serialize(raw);
}

// Names are user data and can be `__proto__` or `constructor`. Reads look at
// own properties only and writes create own data properties, so such a name is
// an ordinary key: a plain `obj[name] = v` with `__proto__` would set the
// prototype and silently add nothing.
function own(obj: Raw, key: string): unknown {
  return Object.hasOwn(obj, key) ? obj[key] : undefined;
}

function put(obj: Raw, key: string, value: unknown): void {
  Object.defineProperty(obj, key, { value, enumerable: true, writable: true, configurable: true });
}

function typeOf(types: Raw, name: string): Raw | null {
  const ot = own(types, name);
  return isPlain(ot) ? ot : null;
}

function fieldOf(types: Raw, objectType: string, field: string): Raw | null {
  const ot = typeOf(types, objectType);
  const f = ot ? own(ot.fields as Raw, field) : undefined;
  return isPlain(f) ? f : null;
}

export function addObjectType(json: string, name: string): string {
  return edit(json, (types) => {
    if (!name || Object.hasOwn(types, name)) return false;
    put(types, name, { fields: {} });
  });
}

export function removeObjectType(json: string, name: string): string {
  return edit(json, (types) => {
    if (!Object.hasOwn(types, name)) return false;
    delete types[name];
  });
}

export function setStrict(json: string, objectType: string, strict: boolean): string {
  return edit(json, (types) => {
    const ot = typeOf(types, objectType);
    if (!ot) return false;
    // Strict is false by default, so switching it off removes the key rather
    // than writing `"strict": false` a hand-edit would not have.
    if (strict) ot.strict = true;
    else delete ot.strict;
  });
}

export function addField(json: string, objectType: string, name: string, type: MemorySchemaFieldType = 'text'): string {
  return edit(json, (types) => {
    const ot = typeOf(types, objectType);
    if (!ot || !name) return false;
    const fields = ot.fields as Raw;
    if (Object.hasOwn(fields, name)) return false;
    put(fields, name, type === 'enum' ? { type, values: [] } : { type });
  });
}

export function removeField(json: string, objectType: string, name: string): string {
  return edit(json, (types) => {
    const ot = typeOf(types, objectType);
    if (!ot || !Object.hasOwn(ot.fields as Raw, name)) return false;
    delete (ot.fields as Raw)[name];
  });
}

export function setFieldType(json: string, objectType: string, name: string, type: MemorySchemaFieldType): string {
  return edit(json, (types) => {
    const f = fieldOf(types, objectType, name);
    if (!f) return false;
    f.type = type;
    // `values` belongs to enum only; the validator refuses it elsewhere.
    if (type === 'enum') {
      if (!Array.isArray(f.values)) f.values = [];
    } else {
      delete f.values;
    }
  });
}

export function setRequired(json: string, objectType: string, name: string, required: boolean): string {
  return edit(json, (types) => {
    const f = fieldOf(types, objectType, name);
    if (!f) return false;
    if (required) f.required = true;
    else delete f.required;
  });
}

/** One allowed value per line; blank lines are dropped, nothing is deduplicated. */
export function parseEnumValues(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

export function setEnumValues(json: string, objectType: string, name: string, values: string[]): string {
  return edit(json, (types) => {
    const f = fieldOf(types, objectType, name);
    if (!f || f.type !== 'enum') return false;
    f.values = values;
  });
}
