import { beforeEach, describe, expect, it, vi } from 'vitest';

const request = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));

const URN = 'hrn:appevent:acme.com:team:ev5';
async function run(urn = URN) {
  const { load } = await import('./+page.server');
  try {
    await load({ params: { urn }, parent: async () => ({}), url: new URL(`http://localhost/app/u/${urn}`), locals: { token: 't' } } as never);
  } catch (e) {
    return e as { status: number; location?: string; body?: { message: string } };
  }
  throw new Error('no redirect or error');
}
const found = { resolveUrn: { kind: 'appevent', id: 'ev5', memoryId: null, organizationId: 'o1' } };

describe('/app/u/hrn:appevent (portal#1949)', () => {
  beforeEach(() => {
    request.mockReset();
  });

  it('lands on the App Activity tab with the event URN as given', async () => {
    request.mockResolvedValueOnce(found).mockResolvedValueOnce({ agentTeamEventsPage: { events: [{ appId: 'app1' }] } });
    const r = await run();
    expect(r.status).toBe(307);
    expect(r.location).toBe(`/app/apps/app1?${new URLSearchParams({ tab: 'events', event: URN })}`);
    expect(request.mock.calls[1][1]).toMatchObject({ appRef: 'hrn:app:acme.com:team' });
  });

  it('gives one and the same 404 for an unresolved, unreadable or empty answer', async () => {
    request.mockResolvedValueOnce({ resolveUrn: null });
    const unresolved = await run();
    request.mockResolvedValueOnce(found).mockResolvedValueOnce({ agentTeamEventsPage: { events: [] } });
    const empty = await run();
    request.mockResolvedValueOnce({ resolveUrn: null });
    const malformed = await run('hrn:appevent:acme.com');
    expect(unresolved.status).toBe(404);
    expect(empty).toEqual(unresolved);
    expect(malformed).toEqual(unresolved);
  });
});
