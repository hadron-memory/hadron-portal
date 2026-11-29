import type { GraphQLClient } from 'graphql-request';
import { extractGqlErrorCode } from '$lib/server/gqlError';
import { TEAM_HEALTH_QUERY } from '$lib/server/queries';
import type { TeamHealth, TeamHealthRead } from '$lib/team-health/present';

/**
 * portal#2322 (hadron-server#4531) — the App team's health for the dark-team
 * banner, classified like the roster read (app-team-roster.ts): a gate
 * refusal is `hidden` (the server answers a non-reader as for an App that
 * doesn't exist — hrn:node:hadronmemory.com:specs:cor:agt:050:21 — and the banner shows that viewer
 * nothing, per the gate's binding reading 2), an outage is `failed`.
 *
 * The SERVER decides darkness (reading 1): `dark` and `episodeStart` are
 * mapped verbatim and never derived here from `oldestWakeAgeSeconds` against
 * `windowSeconds`; the banner's duration and wake counts are display
 * formatting of this answer and nothing more. Never throws; logs no server
 * text. The contract types live in $lib/team-health/present (client-safe).
 */
export async function loadAppTeamHealth(client: GraphQLClient, appRef: string): Promise<TeamHealthRead> {
  try {
    const r = await client.request<{ teamHealth: TeamHealth }>(TEAM_HEALTH_QUERY, { appRef });
    return { kind: 'ok', value: r.teamHealth };
  } catch (e) {
    const code = extractGqlErrorCode(e);
    if (code === 'APP_NOT_FOUND' || code === 'FORBIDDEN') return { kind: 'hidden' };
    // appRef is a URL param: stringify it, so an encoded newline in it cannot
    // forge a log line (blind seat P3-11 on #2718).
    console.warn(`[app-team-health] health read for ${JSON.stringify(appRef)} failed (${code ?? 'transport'})`);
    return { kind: 'failed' };
  }
}
