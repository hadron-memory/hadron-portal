import { json } from '@sveltejs/kit';
import { gqlClient } from '$lib/server/api';
import { fetchAllItems } from '$lib/server/paginate';
import { ORGANIZATIONS_QUERY } from '$lib/server/queries';
import type { Organization } from '$lib/types';
import type { RequestHandler } from './$types';

// portal#3063: the memories the Agent page's "Add memory" picker offers, read
// when the Memories tab opens instead of on every visit to the page. The
// picker offers the memories of EVERY organization the caller is in (not only
// the Agent's); that scope is unchanged here and is portal#3066's to rule on.
//
// It is the same read the page loader used to make, under the caller's own
// token, so it shows nothing the caller could not already see. Each
// organization is cut down to its name, memories and subscriptions: the members
// the full organization list carries (with their emails) never reach the
// browser. The memories themselves keep every field the list selected; they
// are the caller's own readable data (SEC10, portal#3070).
export const GET: RequestHandler = async ({ locals }) => {
  if (!locals.token) {
    return json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const orgs = await fetchAllItems<Organization>(gqlClient(locals.token), ORGANIZATIONS_QUERY, 'organizations');
    return json(
      { orgs: orgs.map((o) => ({ name: o.name, memories: o.memories ?? [], subscriptions: o.subscriptions ?? [] })) },
      { headers: { 'cache-control': 'no-store' } },
    );
  } catch (e) {
    console.error('[agents/memory-pool] read failed:', e);
    return json({ error: 'Failed to load memories' }, { status: 502, headers: { 'cache-control': 'no-store' } });
  }
};
