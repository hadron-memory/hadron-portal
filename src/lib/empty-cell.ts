/** The one rendering of an empty value in an apps or orgs table cell (#2603). */
export const EMPTY_CELL = '—';

/**
 * Text for a generic table cell: null, undefined, an empty or whitespace-only
 * string show a dash; everything else (including `0` and `false`) shows as is.
 * A formatter, when given, runs first and its empty result dashes too.
 */
export function cellText(value: unknown, format?: (v: unknown) => unknown): string {
  const shown = format ? format(value) : value;
  if (shown == null) return EMPTY_CELL;
  const text = String(shown);
  return text.trim() === '' ? EMPTY_CELL : text;
}
