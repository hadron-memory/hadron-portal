import type { GraphQLClient } from 'graphql-request';
import { extractGqlErrorCode } from '$lib/server/gqlError';
import { TEAM_HEALTH_QUERY } from '$lib/server/queries';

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
 * text.
 */
export type TeamHealth = {
  appId: string;
  dark: boolean;
  episodeStart: string | null;
  windowSeconds: number;
  workers: ReadonlyArray<{ workerId: string; role: string | null; oldestWakeAgeSeconds: number | null }>;
};

export type TeamHealthRead =
  | { kind: 'ok'; value: TeamHealth }
  | { kind: 'hidden' }
  | { kind: 'failed' };

export async function loadAppTeamHealth(client: GraphQLClient, appRef: string): Promise<TeamHealthRead> {
  try {
    const r = await client.request<{ teamHealth: TeamHealth }>(TEAM_HEALTH_QUERY, { appRef });
    return { kind: 'ok', value: r.teamHealth };
  } catch (e) {
    const code = extractGqlErrorCode(e);
    if (code === 'APP_NOT_FOUND' || code === 'FORBIDDEN') return { kind: 'hidden' };
    console.warn(`[app-team-health] health read for ${appRef} failed (${code ?? 'transport'})`);
    return { kind: 'failed' };
  }
}
