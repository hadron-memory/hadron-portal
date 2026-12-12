/**
 * `findNodes` serves at most 200 rows however many are asked
 * (hrn:node:hadronmemory.com:specs:cor:api:090:04), and does not yet say whether
 * more match. So a full page is followed by a one-row read just past it (#3098).
 * A stopgap: hadron-server#2212's own signal replaces it.
 */
export const FIND_NODES_PAGE_MAX = 200;

/**
 * Whether more rows match than the full-size page that returned `served`.
 * `readPastPage` must repeat that read with `limit: 1, offset: 200`.
 *
 * A short page is read as the end because the resolver (`findNodes` in
 * hadron-server's `resolvers.query.node.ts`) pages in the database on the list,
 * keyword, regex and vector paths; only a row changing between the ranking and
 * the hydrate drops one. A vector search that stops early says so itself
 * (`degraded: stopped_early`), which the search surface already reports.
 *
 * A probe that fails leaves the answer unknown. That is reported as `true`, so a
 * list that may be cut is never shown as whole, and the rows already read are
 * kept: the second read can be refused alone (regex search is rate limited).
 */
export async function hasRowsPastPage(
  served: number,
  readPastPage: () => Promise<unknown[]>,
): Promise<boolean> {
  if (served < FIND_NODES_PAGE_MAX) return false;
  try {
    return (await readPastPage()).length > 0;
  } catch (e) {
    console.error('[findNodes] read past the page failed:', e);
    return true;
  }
}
