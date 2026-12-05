/**
 * portal#1949 — the App's Activity stream. The server's `agentTeamEventsPage` is the only gate and the only
 * filter: every row it serves is shown, and a kind is asked of the server, never applied here.
 */
import type { GraphQLClient } from 'graphql-request';
import { extractGqlErrorCode } from '$lib/server/gqlError';
import { APP_ACTIVITY_QUERY, RESOLVE_URN_QUERY } from '$lib/server/queries';
import { composeUrnV2, parseUrnV2 } from '$lib/urn/parse-urn';
import { ACTIVITY_KINDS, type ActivityEvent, type ActivityKind, type ActivityView } from '$lib/activity/types';

const PAGE = 50;
/** How many newer events are shown above a linked one. */
const ABOVE = 10;

const KIND_ARGS: Record<ActivityKind, { codePrefix?: string; alarmsOnly?: true }> = {
  all: {},
  tasks: { codePrefix: 'task.' },
  alarms: { alarmsOnly: true },
  availability: { codePrefix: 'availability.' },
  assignment: { codePrefix: 'assignment.' },
  hosts: { codePrefix: 'host.' },
  questions: { codePrefix: 'question.' },
  app: { codePrefix: 'app.' },
};

type Page = { events: ActivityEvent[]; hasMore: boolean; nextCursor: string | null };

/**
 * The App an event URN names, as an App URN: what the server itself reads out of it before it applies the
 * event gate. This reads a URN; it never composes an event's.
 */
export function appRefOfEventUrn(urn: string): string | null {
  try {
    const p = parseUrnV2(urn.trim());
    return p.type === 'appevent' && p.segments.length === 2 ? composeUrnV2('app', p.root, p.segments[0]) : null;
  } catch {
    return null;
  }
}

const NOT_FOUND_CODES = new Set(['APP_NOT_FOUND', 'FORBIDDEN', 'PERMISSION_DENIED', 'NOT_FOUND', 'BAD_USER_INPUT']);

export async function loadActivity(client: GraphQLClient, appRef: string, params: URLSearchParams): Promise<ActivityView> {
  const asked = params.get('kind');
  const filter = (ACTIVITY_KINDS as readonly string[]).includes(asked ?? '') ? (asked as ActivityKind) : 'all';
  const eventUrn = params.get('event');
  const before = params.get('evBefore');
  const after = params.get('evAfter');
  const read = async (args: Record<string, unknown>): Promise<Page> => {
    const r = await client.request<{ agentTeamEventsPage: Page }>(APP_ACTIVITY_QUERY, {
      appRef, limit: PAGE, newestFirst: true, ...KIND_ARGS[filter], ...args,
    });
    return r.agentTeamEventsPage;
  };
  // `newer` is the cursor to step toward the present from: the top row, unless this is the newest page.
  const ok = (page: Page, selectedId: string | null, isNewest: boolean): ActivityView => ({
    kind: 'ok', events: page.events, filter, selectedId, older: page.hasMore ? page.nextCursor : null,
    newer: isNewest ? null : (page.events[0]?.id ?? null), paged: !isNewest || !!selectedId,
  });
  try {
    if (before) return ok(await read({ before }), null, false);
    if (after) {
      const page = await read({ after, newestFirst: false });
      // Nothing beyond this page: show the newest page, which is full and has no newer step.
      if (!page.hasMore) return ok(await read({}), null, true);
      const events = [...page.events].reverse();
      return ok({ events, hasMore: true, nextCursor: events.at(-1)?.id ?? null }, null, false);
    }
    if (eventUrn === null) return ok(await read({}), null, true);
    if (!appRefOfEventUrn(eventUrn)) return { kind: 'event-not-found' };
    const { resolveUrn } = await client.request<{ resolveUrn: { kind: string; id: string } | null }>(RESOLVE_URN_QUERY, { urn: eventUrn });
    if (resolveUrn?.kind !== 'appevent') return { kind: 'event-not-found' };
    const id = resolveUrn.id;
    // No read returns one event. So: the events just after it, then the page that ends the newest of those.
    // `after` also refuses an id that is not this App's, which is the same not-found.
    const newer = (await read({ after: id, newestFirst: false, limit: ABOVE + 1 })).events;
    // Fewer than asked means nothing newer is left out of the newest page.
    for (const anchor of [newer.length > ABOVE ? newer.at(-1) : undefined, newer[0]]) {
      const page = await read(anchor ? { before: anchor.id } : {});
      if (page.events.some((e) => e.id === id)) return ok(page, id, !anchor);
    }
    return { kind: 'event-not-found' };
  } catch (e) {
    const code = extractGqlErrorCode(e);
    if (eventUrn !== null && code && NOT_FOUND_CODES.has(code)) return { kind: 'event-not-found' };
    if (code === 'APP_NOT_FOUND' || code === 'FORBIDDEN') return { kind: 'hidden' };
    console.warn(`[activity] read for ${appRef} failed: ${code ?? 'no code'}`);
    return { kind: 'failed' };
  }
}
