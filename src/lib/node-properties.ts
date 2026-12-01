/**
 * portal#2838 — property columns in the node list. A node's `properties` (the
 * typed record of hrn:node:hadronmemory.com:specs:cor:dmo:020:05) stays OUT of the lean list rows (#518); the
 * list reads it lazily, for the displayed rows only, and only while at least
 * one property column is on. Only `properties` is ever read: it is plaintext at
 * rest, so the columns work on an encrypted memory. `data` is a different,
 * unschematised field and is ciphertext there (hrn:node:hadronmemory.com:specs:cor:sec:040:05), so it is never
 * offered as a column. Pure: no fetching, no DOM.
 */
import { declaredObjectType, type MemorySchema } from '$lib/schema/memory-schema';

/** One node's properties, as the lazy read returns it. Null: the node carries none. */
export interface NodePropertiesRow {
  id: string;
  properties: Record<string, unknown> | null;
}

/** A column id that cannot collide with a built-in column ("name", "description", …). */
export function propertyColumnId(field: string): string {
  return `property:${field}`;
}

/**
 * A node's value for a field: only a property the record itself carries (portal#2871). A column
 * named `__proto__` or `constructor` must not read what every object inherits.
 */
export function propertyValue(record: Record<string, unknown> | null | undefined, field: string): unknown {
  return record && Object.hasOwn(record, field) ? record[field] : undefined;
}

/** What a property cell shows. A missing or null value is blank (#2838 acceptance 3). */
export function propertyCellText(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

export interface PropertyColumnChoices {
  /** Declared field names, sorted: the chosen collection's, or every collection's when none is chosen. */
  declared: string[];
  /**
   * Whether an undeclared field can be added by name. A memory with no schema,
   * a non-strict or undeclared collection, or no collection chosen can carry
   * undeclared keys; a strict collection cannot, so it offers none.
   */
  canAdd: boolean;
}

/** Where the column choices come from (the #2838 gate's binding line). */
export function propertyColumnChoices(schema: MemorySchema | null, objectType: string): PropertyColumnChoices {
  if (!schema) return { declared: [], canAdd: true };
  if (!objectType) {
    const all = Object.values(schema.objectTypes).flatMap((c) => Object.keys(c.fields));
    return { declared: [...new Set(all)].sort(), canAdd: true };
  }
  const collection = declaredObjectType(schema, objectType);
  if (!collection) return { declared: [], canAdd: true };
  return { declared: Object.keys(collection.fields).sort(), canAdd: collection.strict !== true };
}

/**
 * The chosen columns that still apply after the object type changed: all of
 * them where undeclared fields are allowed, else only the declared ones (a
 * strict collection carries nothing else, so any other column would be blank).
 */
export function keepPropertyColumns(chosen: readonly string[], choices: PropertyColumnChoices): string[] {
  return choices.canAdd ? [...chosen] : chosen.filter((f) => choices.declared.includes(f));
}

/** The field a property column shows, or null for a built-in column. */
export function propertyFieldOf(columnId: string): string | null {
  return columnId.startsWith('property:') ? columnId.slice('property:'.length) : null;
}
