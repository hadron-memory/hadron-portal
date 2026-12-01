// portal#2839: reads the structured filter and sort back out of a stored view. A stored record is
// untrusted JSON. `dropped` says something was stored and could not be used, which the caller must
// tell the reader; an absent value (a view saved before the filter existed) is not a fault. A stored
// value passes the same checks as a sent one (door-query); a refusal by the server is a separate path.
import { parseDoorSort, parseDoorWhere, type Where } from './door-query';
import type { PropertySort } from './property-sort';

export interface Restored<T> {
  value: T | null;
  dropped: boolean;
}

const restored = <T>(parsed: T | null | 'invalid'): Restored<T> =>
  parsed === 'invalid' ? { value: null, dropped: true } : { value: parsed, dropped: false };

export const readStoredWhere = (raw: unknown): Restored<Where> => restored(parseDoorWhere(raw));

export const readStoredSortProperty = (raw: unknown): Restored<PropertySort> => restored(parseDoorSort(raw));
