// portal#2839: reads the structured filter and sort back out of a stored view. A stored record is
// untrusted JSON. `dropped` says something was stored and could not be used, which the caller must
// tell the reader; an absent value (a view saved before the filter existed) is not a fault.
import { isPlainObject, parsePropertySort, type PropertySort } from './property-sort';

export interface Restored<T> {
  value: T | null;
  dropped: boolean;
}

/**
 * Only the outer shape is judged: the predicate grammar is the server's
 * (hrn:node:hadronmemory.com:specs:cor:api:090:04, hrn:node:hadronmemory.com:specs:cor:api:170:03), and its refusal is a separate path.
 */
export function readStoredWhere(raw: unknown): Restored<Record<string, unknown>> {
  if (raw == null) return { value: null, dropped: false };
  if (!isPlainObject(raw) || Object.keys(raw).length === 0) return { value: null, dropped: true };
  return { value: raw, dropped: false };
}

export function readStoredSortProperty(raw: unknown): Restored<PropertySort> {
  const sort = parsePropertySort(raw);
  return sort === 'invalid' ? { value: null, dropped: true } : { value: sort, dropped: false };
}
