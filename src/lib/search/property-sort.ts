// The one shape rule for a property sort (#589, server #719: NodePropertySort), shared by the
// search endpoint and by anything that restores a stored sort, so the two cannot drift. Shallow:
// the enums and a path of strings. The server owns the deeper rules.
export interface PropertySort {
  path: string[];
  field: 'properties' | 'data';
  as: 'text' | 'number' | 'datetime' | 'boolean';
  direction: 'asc' | 'desc';
}

const COLUMNS = new Set<unknown>(['properties', 'data']);
const CASTS = new Set<unknown>(['text', 'number', 'datetime', 'boolean']);
const DIRECTIONS = new Set<unknown>(['asc', 'desc']);

export function isNonArrayObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** null = none asked for; 'invalid' = something was there and it is not a sort. */
export function parsePropertySort(raw: unknown): PropertySort | null | 'invalid' {
  if (raw == null) return null;
  if (!isNonArrayObject(raw)) return 'invalid';
  const { path, field, as, direction } = raw;
  if (!Array.isArray(path) || path.length === 0 || !path.every((p) => typeof p === 'string' && p !== '')) {
    return 'invalid';
  }
  const f = field === undefined ? 'properties' : field;
  const a = as === undefined ? 'text' : as;
  const d = direction === undefined ? 'asc' : direction;
  if (!COLUMNS.has(f) || !CASTS.has(a) || !DIRECTIONS.has(d)) return 'invalid';
  return { path: path as string[], field: f, as: a, direction: d } as PropertySort;
}
