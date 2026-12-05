import { describe, expect, it, vi } from 'vitest';
import { ClientError } from 'graphql-request';
import { loadActivity, appRefOfEventUrn } from './app-activity';

const URN = 'hrn:appevent:acme.com:team:ev5';
const ev = (n: number) => ({ id: `ev${n}`, urn: `hrn:appevent:acme.com:team:ev${n}`, type: 'task.started' });
const refusal = (code: string) => new ClientError({ status: 200, errors: [{ message: 'x', extensions: { code } }] } as never, { query: '' });

/** A stream of ev1 (oldest) … ev9, answering as `agentTeamEventsPage` does; `hidden` rows are never served. */
function server(opts: { resolve?: unknown; fail?: string } = {}) {
  const all = Array.from({ length: 9 }, (_, i) => ev(i + 1));
  const request = vi.fn(async (query: string, v: Record<string, unknown>) => {
    if (query.includes('resolveUrn')) return { resolveUrn: 'resolve' in opts ? opts.resolve : { kind: 'appevent', id: String(v.urn).split(':').at(-1) } };
    if (opts.fail) throw refusal(opts.fail);
    let rows = v.newestFirst ? [...all].reverse() : [...all];
    for (const key of ['after', 'before'] as const) {
      if (!v[key]) continue;
      const at = rows.findIndex((e) => e.id === v[key]);
      if (at < 0) throw refusal('BAD_USER_INPUT');
      rows = rows.slice(at + 1);
    }
    const items = rows.slice(0, v.limit as number);
    const hasMore = rows.length > items.length;
    return { agentTeamEventsPage: { events: items, hasMore, nextCursor: hasMore ? items.at(-1)!.id : null } };
  });
  return { client: { request } as never, request };
}
const q = (s = '') => new URLSearchParams(s);

describe('loadActivity (portal#1949)', () => {
  it('returns every row the server served, newest first, with the server urn verbatim', async () => {
    const s = server();
    const view = await loadActivity(s.client, 'app1', q());
    expect(view.kind === 'ok' && view.events.map((e) => e.urn)).toEqual([9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => ev(n).urn));
  });

  it('asks the server for a kind and never filters here', async () => {
    const s = server();
    const view = await loadActivity(s.client, 'app1', q('kind=tasks'));
    expect(s.request.mock.calls[0][1]).toMatchObject({ codePrefix: 'task.' });
    expect(view.kind === 'ok' && view.events).toHaveLength(9);
    await loadActivity(s.client, 'app1', q('kind=alarms'));
    expect(s.request.mock.calls[1][1]).toMatchObject({ alarmsOnly: true });
  });

  it('opens the list on the linked event, with events on both sides of it', async () => {
    const view = await loadActivity(server().client, 'app1', q(`event=${URN}`));
    expect(view.kind).toBe('ok');
    if (view.kind !== 'ok') return;
    expect(view.selectedId).toBe('ev5');
    expect(view.events.map((e) => e.id)).toEqual(['ev9', 'ev8', 'ev7', 'ev6', 'ev5', 'ev4', 'ev3', 'ev2', 'ev1']);
  });

  it('answers the one not-found state for a missing, malformed, unreadable or other-App event', async () => {
    const answers = [
      await loadActivity(server({ resolve: null }).client, 'app1', q(`event=${URN}`)),
      await loadActivity(server().client, 'app1', q('event=nonsense')),
      await loadActivity(server({ resolve: { kind: 'app', id: 'a' } }).client, 'app1', q(`event=${URN}`)),
      await loadActivity(server().client, 'app1', q('event=hrn:appevent:acme.com:other:zz')),
      await loadActivity(server({ fail: 'APP_NOT_FOUND' }).client, 'app1', q(`event=${URN}`)),
    ];
    for (const answer of answers) expect(answer).toEqual({ kind: 'event-not-found' });
  });

  it('says hidden when the server refuses the stream, and failed for a fault', async () => {
    expect(await loadActivity(server({ fail: 'APP_NOT_FOUND' }).client, 'app1', q())).toEqual({ kind: 'hidden' });
    expect(await loadActivity(server({ fail: 'INTERNAL_SERVER_ERROR' }).client, 'app1', q())).toEqual({ kind: 'failed' });
  });

  it('reads the App part of an event URN, and nothing from anything else', () => {
    expect(appRefOfEventUrn(URN)).toBe('hrn:app:acme.com:team');
    expect(appRefOfEventUrn('hrn:app:acme.com:team')).toBeNull();
    expect(appRefOfEventUrn('hrn:appevent:acme.com')).toBeNull();
  });
});

describe('loadActivity: a linked event deep in the stream', () => {
  it('shows it among newer and older neighbours when more than ten events are newer', async () => {
    const all = Array.from({ length: 200 }, (_, i) => ({ id: `e${i}` }));
    const request = vi.fn(async (query: string, v: Record<string, unknown>) => {
      if (query.includes('resolveUrn')) return { resolveUrn: { kind: 'appevent', id: 'e100' } };
      let rows = v.newestFirst ? [...all].reverse() : [...all];
      const cursor = (v.after ?? v.before) as string | undefined;
      if (cursor) rows = rows.slice(rows.findIndex((e) => e.id === cursor) + 1);
      const items = rows.slice(0, v.limit as number);
      return { agentTeamEventsPage: { events: items, hasMore: true, nextCursor: items.at(-1)!.id } };
    });
    const view = await loadActivity({ request } as never, 'app1', q(`event=${URN}`));
    const ids = view.kind === 'ok' ? view.events.map((e) => e.id) : [];
    expect(ids).toContain('e100');
    expect(ids).toContain('e109');
    expect(ids).toContain('e61');
  });
});

describe('loadActivity: stepping toward newer events', () => {
  /** e0 (oldest) … e199, paged as `agentTeamEventsPage` pages. */
  const stream = (linked = 'e100') => {
    const all = Array.from({ length: 200 }, (_, i) => ({ id: `e${i}` }));
    const request = vi.fn(async (query: string, v: Record<string, unknown>) => {
      if (query.includes('resolveUrn')) return { resolveUrn: { kind: 'appevent', id: linked } };
      let rows = v.newestFirst ? [...all].reverse() : [...all];
      const cursor = (v.after ?? v.before) as string | undefined;
      if (cursor) rows = rows.slice(rows.findIndex((e) => e.id === cursor) + 1);
      const items = rows.slice(0, v.limit as number);
      return { agentTeamEventsPage: { events: items, hasMore: rows.length > items.length, nextCursor: items.at(-1)?.id ?? null } };
    });
    return { request } as never;
  };
  const load = async (s: string, linked?: string) => {
    const view = await loadActivity(stream(linked), 'app1', q(s));
    if (view.kind !== 'ok') throw new Error(view.kind);
    return view;
  };

  it('shows ten newer events above a linked one, and offers the ones newer still', async () => {
    const view = await load(`event=${URN}`);
    expect(view.events.findIndex((e) => e.id === 'e100')).toBe(10);
    expect(view.newer).toBe('e110');
  });

  it('reads the page just newer than a cursor, newest first, and can step both ways from it', async () => {
    const view = await load('evAfter=e110');
    expect([view.events[0].id, view.events.at(-1)!.id]).toEqual(['e160', 'e111']);
    expect(view).toMatchObject({ newer: 'e160', older: 'e111', paged: true });
  });

  it('shows the newest page once nothing is newer than it', async () => {
    const view = await load('evAfter=e180');
    expect(view.events[0].id).toBe('e199');
    expect(view).toMatchObject({ newer: null, paged: false });
  });

  it('offers newer events from an older page, and none from the newest', async () => {
    expect((await load('evBefore=e100')).newer).toBe('e99');
    expect((await load('')).newer).toBeNull();
    expect((await load(`event=${URN}`, 'e195')).newer).toBeNull();
  });
});
