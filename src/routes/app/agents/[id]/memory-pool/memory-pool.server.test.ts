import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ORGANIZATIONS_QUERY } from '$lib/server/queries';

const request = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));

beforeEach(() => { request.mockReset(); });

async function get(token: string | null) {
  const { GET } = await import('./+server');
  return GET({ locals: { token } } as never);
}

describe('GET /app/agents/[id]/memory-pool (portal#3063)', () => {
  it('answers 401 without a session, reading nothing', async () => {
    expect((await get(null)).status).toBe(401);
    expect(request).not.toHaveBeenCalled();
  });

  it("returns each organization's name, memories and subscriptions, and not its members", async () => {
    request.mockResolvedValue({
      organizations: {
        items: [{ id: 'o-1', name: 'Acme', members: [{ user: { email: 'private@example.com' } }], memories: [{ id: 'm-1' }], subscriptions: [{ memory: { id: 'm-2' } }], agents: [{ id: 'a' }], apps: [] }],
        total: 1,
      },
    });
    const res = await get('tok');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ orgs: [{ name: 'Acme', memories: [{ id: 'm-1' }], subscriptions: [{ memory: { id: 'm-2' } }] }] });
    expect(request).toHaveBeenCalledWith(ORGANIZATIONS_QUERY, expect.objectContaining({ offset: 0 }));
  });

  it('answers 502 with a fixed body when the read fails, never the upstream text', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    request.mockRejectedValue(new Error('INJECTED-UPSTREAM-DETAIL'));
    const res = await get('tok');
    expect(res.status).toBe(502);
    expect(JSON.stringify(await res.json())).not.toContain('INJECTED');
  });
});
