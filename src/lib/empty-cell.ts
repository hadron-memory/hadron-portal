/** The one rendering of an empty value in a table cell (#2603 apps and orgs, #2773 every route tree). */
export const EMPTY_CELL = '—';

/**
 * Text for a generic table cell: null, undefined, an empty or whitespace-only
 * string show a dash; everything else (including `0` and `false`) shows as is.
 * A formatter, when given, runs first and its empty result dashes too.
 *
 * A formatter or accessor whose result goes through here returns the empty
 * string for an absent value rather than a dash of its own, so that `cellTitle`
 * stays blank on it. Some older tables still write their own dash.
 */
export function cellText(value: unknown, format?: (v: unknown) => unknown): string {
  return cellTitle(value, format) || EMPTY_CELL;
}

/**
 * The `title` of a generic table cell: the full text the cell shows, so a
 * truncated value can be read in a tooltip, and blank wherever the cell shows
 * the dash. A null cell's title says no more than its dash: some nulls are
 * values withheld from the caller (an App's AI configuration for anyone but
 * its owner, hrn:node:hadronmemory.com:specs:cor:dmo:050:10), and a guessed or
 * default text there would claim more than the portal was told.
 */
export function cellTitle(value: unknown, format?: (v: unknown) => unknown): string {
  const shown = format ? format(value) : value;
  if (shown == null) return '';
  const text = String(shown);
  return text.trim() === '' ? '' : text;
}
