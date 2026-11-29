// portal#2322 — the dark-team banner's isolated, bounded read, on the
// roster/+server.ts contract: this response feeds a background fetch, so a
// failing or hung read answers `{ kind: 'failed' }` with status 200 — never a
// throw, never server text — and costs the banner only, never any page. The
// read is bounded at the same optional-list bound the loader uses, so a hung
// teamHealth cannot hold this request's connection either. A session-less
// caller is NOT a degraded read: it gets the endpoint's 401, because there is
// no member to gate.
//
// Access control is the GraphQL query's (`teamHealth(appRef:)` gates on
// App tasks-and-events read, hrn:node:hadronmemory.com:specs:cor:agt:050:21) with the caller's own token,
// exactly as for the page load. No portal-side gate is re-implemented here.
import { json } from '@sveltejs/kit';
import { gqlClient } from '$lib/server/api';
import { loadAppTeamHealth } from '$lib/server/app-team-health';
import type { TeamHealthRead } from '$lib/team-health/present';
import { OPTIONAL_LIST_TIMEOUT_MS, withTimeout } from '$lib/server/with-timeout';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, locals }) => {
  const headers = { 'cache-control': 'no-store' };
  if (!locals.token || !locals.user?.id) {
    return json({ kind: 'failed' } satisfies TeamHealthRead, { status: 401, headers });
  }
  const read = await withTimeout(
    loadAppTeamHealth(gqlClient(locals.token), params.appId),
    OPTIONAL_LIST_TIMEOUT_MS,
    { kind: 'failed' } satisfies TeamHealthRead,
  );
  return json(read, { headers });
};
