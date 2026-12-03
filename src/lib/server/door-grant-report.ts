/**
 * portal#2979: run an install door through its `*WithGrantReport` successor. The old mutation is used
 * ONLY when the server rejects the successor as an unknown field, which happens at validation, before
 * anything runs. After any other failure nothing is retried: it could run the act twice.
 */
import type { GraphQLClient } from 'graphql-request';
import { readDoorReport, reportAppIds, type DoorGrantOutcome } from '$lib/grants/door-report';
import { DOOR_REPORT_APP_QUERY } from '$lib/server/queries';
import { withTimeout } from '$lib/server/with-timeout';

type Client = Pick<GraphQLClient, 'request'>;

/** graphql-js's own validation message for a missing root field (as in chatToolChoice.ts). */
function unknownMutation(error: unknown, field: string): boolean {
  const errors = (error as { response?: { errors?: unknown } } | null)?.response?.errors;
  return Array.isArray(errors) && errors.length > 0 && errors.every((e) =>
    e !== null && typeof e === 'object' && typeof e.message === 'string' &&
    e.message.startsWith(`Cannot query field "${field}" on type "Mutation".`) &&
    e.path == null && (e.extensions?.code === undefined || e.extensions.code === 'GRAPHQL_VALIDATION_FAILED'));
}

const NAMED_APPS_MAX = 20;
const APP_NAME_TIMEOUT_MS = 3000;

/** Best effort: names and URNs for the Apps in a report. A miss leaves the App shown by its id. */
async function namedApps(client: Client, ids: string[]) {
  const apps: Record<string, { name: string; urn: string | null }> = {};
  await Promise.all(ids.slice(0, NAMED_APPS_MAX).map(async (id) => {
    const found = await withTimeout(
      Promise.resolve()
        .then(() => client.request<{ app: { name: string; urn: string | null } | null }>(DOOR_REPORT_APP_QUERY, { ref: id }))
        .then((r) => r?.app ?? null)
        .catch(() => null),
      APP_NAME_TIMEOUT_MS,
      null,
    );
    if (found?.name) apps[id] = { name: found.name, urn: found.urn ?? null };
  }));
  return apps;
}

export async function runWithGrantReport<E>(
  client: Client,
  door: { successor: { field: string; entity: string; document: string }; old: { field: string; document: string } },
  variables: Record<string, unknown>,
): Promise<{ entity: E; grantOutcome: DoorGrantOutcome }> {
  type Payload = Record<string, unknown> & { grantRequests?: unknown };
  let result: Record<string, Payload>;
  try {
    result = await client.request<Record<string, Payload>>(door.successor.document, variables);
  } catch (error) {
    if (!unknownMutation(error, door.successor.field)) throw error;
    const old = await client.request<Record<string, E>>(door.old.document, variables);
    return { entity: old[door.old.field], grantOutcome: { kind: 'unsupported' } };
  }
  const payload = result[door.successor.field];
  const report = readDoorReport(payload.grantRequests);
  return {
    entity: payload[door.successor.entity] as E,
    grantOutcome: report ? { kind: 'report', report, apps: await namedApps(client, reportAppIds(report)) } : { kind: 'unavailable' },
  };
}
