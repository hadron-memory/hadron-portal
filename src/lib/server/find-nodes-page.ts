/**
 * `findNodes` serves at most 200 rows however many are asked
 * (hrn:node:hadronmemory.com:specs:cor:api:090:04), and does not yet say whether
 * more match. So a full page is followed by a one-row read just past it (#3098).
 * A stopgap: hadron-server#2212's own signal replaces it.
 */
export const FIND_NODES_PAGE_MAX = 200;

/** What the one-row read answered. A read that cannot report on itself sends `hits` alone. */
export type PastPageRead = { hits: unknown[]; reason?: string | null; degraded?: string | null };

/**
 * An empty answer proves nothing when the search stopped before it finished, or
 * did not run at all. Other codes (an encrypted memory left out) say nothing
 * about how many rows match, and the first read carries them too.
 */
function lookedPastPage({ reason, degraded }: PastPageRead): boolean {
  if (reason === 'no_vector_index' || reason === 'embedding_unavailable') return false;
  return ![reason, ...(degraded ?? '').split(',')].some((code) => code?.trim() === 'stopped_early');
}

/**
 * Whether rows may match beyond the full-size page that returned `served`:
 * `true` is "more, or unknown", never a promise that more exist.
 * `readPastPage` must repeat that read with `limit: 1, offset: 200`.
 *
 * A short page is read as the end because the resolver (`findNodes` in
 * hadron-server's `resolvers.query.node.ts`) pages in the database on the list,
 * keyword and regex paths, where only a row changing between the ranking and the
 * hydrate drops one. A vector page left short is re-ranked, and says
 * `stopped_early` if it is still incomplete, which the search surface reports.
 *
 * A probe that fails, or answers empty without having looked, leaves the answer
 * unknown. That is reported as `true`, so a list that may be cut is never shown
 * as whole, and the rows already read are kept: the second read can be refused
 * alone (regex search is rate limited).
 */
export async function mayHaveRowsPastPage(
  served: number,
  readPastPage: () => Promise<PastPageRead>,
): Promise<boolean> {
  if (served < FIND_NODES_PAGE_MAX) return false;
  try {
    const past = await readPastPage();
    return past.hits.length > 0 || !lookedPastPage(past);
  } catch (e) {
    console.error('[findNodes] read past the page failed:', e);
    return true;
  }
}
