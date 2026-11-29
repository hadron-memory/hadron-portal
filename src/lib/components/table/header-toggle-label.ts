// #2701: the folded header's toggle names the controls the frame holds, built
// from the parts that exist rather than one string per combination.
import { tableStrings } from '$lib/i18n/table-strings';

export function headerToggleLabel(has: { search: boolean; views: boolean; columns: boolean }): string {
  const parts = [
    has.search ? tableStrings.headerPartSearch() : '',
    has.views ? tableStrings.headerPartViews() : '',
    has.columns ? tableStrings.headerPartColumns() : '',
  ].filter(Boolean);
  if (parts.length === 0) return tableStrings.headerNothing();
  const [first, ...rest] = parts;
  const head = first.charAt(0).toUpperCase() + first.slice(1);
  if (rest.length === 0) return head;
  if (rest.length === 1) return tableStrings.headerJoinTwo(head, rest[0]);
  return tableStrings.headerJoinThree(head, rest[0], rest[1]);
}
