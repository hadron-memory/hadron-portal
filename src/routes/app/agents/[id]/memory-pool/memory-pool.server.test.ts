/**
 * portal#3066: the "Add memory" picker offers the memories of the Agent's own organization plus the memories that
 * organization subscribed to, for every caller, platform admins included.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const request = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));

beforeEach(() => { request.mockReset(); });

async function get(token: string | null, agentId = 'agent-a', search = '') {
  const { GET } = await import('./+server');
  const url = new URL(`http://portal/app/agents/${agentId}/memory-pool${search}`);
  return GET({ locals: { token }, params: { id: agentId }, url } as never);
}

const mem = (id: string, owner: string) => ({
  id, urn: `hrn:mem:${owner}.com:${id}`, name: `Memory ${id}`, visibility: 'ORGANIZATION', class: 'knowledge',
  // More than the picker asks for: the endpoint must not pass it on.
  organization: { name: `${owner} Inc` }, userId: 'u-secret',
});
const ORGS: Record<string, { id: string; name: string; memories: unknown[]; subscriptions: unknown[] }> = {
  'o-a': { id: 'o-a', name: 'Acme', memories: [mem('a1', 'acme'), mem('a2', 'acme')], subscriptions: [{ memory: mem('b-shared', 'beta') }] },
  'o-b': { id: 'o-b', name: 'Beta', memories: [mem('b-own', 'beta'), mem('b-shared', 'beta')], subscriptions: [{ memory: mem('c-sub-of-b', 'gamma') }] },
};
const AGENTS: Record<string, { id: string; organizationId: string | null }> = {
  'agent-a': { id: 'agent-a', organizationId: 'o-a' },
  'agent-personal': { id: 'agent-personal', organizationId: null },
};

const refusal = (code: string, path: string[] = ['organization']) =>
  Object.assign(new Error('INJECTED-UPSTREAM-DETAIL'), { response: { errors: [{ path, extensions: { code } }] } });

/**
 * A server with two organizations. An organization row carries only the lists the document selects, so a query that
 * forgets `subscriptions` gets none, as on the real server.
 */
function serve({ visibleOrgs = ['o-a', 'o-b'] }: { visibleOrgs?: string[] } = {}) {
  const row = (document: string, id: string) => {
    const o = ORGS[id]!;
    return {
      id: o.id, name: o.name, members: [{ user: { email: 'private@example.com' } }],
      memories: /\bmemories\b/.test(document) ? o.memories : undefined,
      subscriptions: /\bsubscriptions\b/.test(document) ? o.subscriptions : undefined,
    };
  };
  request.mockImplementation(async (document: string, variables: { ref?: string; offset?: number }) => {
    if (/\borganizations\(/.test(document)) {
      const items = (variables.offset ?? 0) === 0 ? visibleOrgs.map((id) => row(document, id)) : [];
      return { organizations: { items, total: visibleOrgs.length } };
    }
    if (/\bagent\(ref:/.test(document)) return { agent: AGENTS[variables.ref!] ?? null };
    if (/\borganization\(ref:/.test(document)) {
      if (!visibleOrgs.includes(variables.ref!)) throw refusal('FORBIDDEN');
      return { organization: row(document, variables.ref!) };
    }
    throw new Error(`unexpected document: ${document}`);
  });
}

type Body = { orgs: Array<{ name: string; memories: Array<{ id: string }>; subscriptions: Array<{ memory: { id: string } }> }> };
const offeredIds = (body: Body) => body.orgs.flatMap((o) => [...o.memories.map((m) => m.id), ...o.subscriptions.map((s) => s.memory.id)]).sort();

describe('GET /app/agents/[id]/memory-pool (portal#3066)', () => {
  it('offers a member of one organization exactly its memories and subscriptions', async () => {
    serve({ visibleOrgs: ['o-a'] });
    const res = await get('tok');
    expect(res.status).toBe(200);
    expect(offeredIds(await res.json())).toEqual(['a1', 'a2', 'b-shared']);
  });

  it("offers a caller in two organizations only the Agent's: a memory of the other one only when subscribed", async () => {
    serve();
    const ids = offeredIds(await (await get('tok')).json());
    // `b-shared` is Beta's memory that Acme subscribed to; `b-own` and Beta's own subscription are not offered.
    expect(ids).toEqual(['a1', 'a2', 'b-shared']);
  });

  it('gives a platform admin, who sees every organization, the same set as a member', async () => {
    serve({ visibleOrgs: ['o-a', 'o-b'] });
    const admin = offeredIds(await (await get('tok')).json());
    serve({ visibleOrgs: ['o-a'] });
    expect(admin).toEqual(offeredIds(await (await get('tok')).json()));
  });

  it('takes the organization from the Agent, never from the request', async () => {
    serve();
    const res = await get('tok', 'agent-a', '?organizationId=o-b&org=o-b');
    expect(offeredIds(await res.json())).toEqual(['a1', 'a2', 'b-shared']);
    for (const [, variables] of request.mock.calls) expect(Object.values(variables as object)).not.toContain('o-b');
  });

  it('sends the names and the picker fields only: no members, emails or other organizations', async () => {
    serve();
    const res = await get('tok');
    expect(res.headers.get('cache-control')).toBe('no-store');
    const picked = (id: string, owner: string) => ({ id, urn: `hrn:mem:${owner}.com:${id}`, name: `Memory ${id}`, visibility: 'ORGANIZATION', class: 'knowledge' });
    expect(await res.json()).toEqual({
      orgs: [{ name: 'Acme', memories: [picked('a1', 'acme'), picked('a2', 'acme')], subscriptions: [{ memory: picked('b-shared', 'beta') }] }],
    });
  });

  it.each([
    ['an Agent with no organization', 'agent-personal'],
    ['an Agent the caller cannot read', 'agent-gone'],
  ])('offers nothing for %s, reading no organization', async (_label, agentId) => {
    serve();
    const res = await get('tok', agentId);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ orgs: [] });
    expect(request.mock.calls.every(([document]) => !/\borganizations?\(/.test(document as string))).toBe(true);
  });

  it("offers nothing to a caller who may not read the Agent's organization, and reads no wider", async () => {
    serve({ visibleOrgs: ['o-b'] });
    const res = await get('tok');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ orgs: [] });
    expect(request.mock.calls.every(([document]) => !/\borganizations\(/.test(document as string))).toBe(true);
  });

  // A refusal deeper in the read says nothing about the caller's place in the organization: an empty pool would
  // pass a failed read off as "nothing to add".
  it.each([['memories'], ['subscriptions'], ['subscriptions', '0', 'memory']])(
    'answers 502, not an empty pool, when a FORBIDDEN comes from organization.%s',
    async (...field) => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      serve();
      const answer = request.getMockImplementation()!;
      request.mockImplementation(async (document: string, variables: object) => {
        if (/\borganization\(ref:/.test(document)) throw refusal('FORBIDDEN', ['organization', ...field]);
        return answer(document, variables);
      });
      expect((await get('tok')).status).toBe(502);
    },
  );

  it('answers 401 without a session, reading nothing', async () => {
    expect((await get(null)).status).toBe(401);
    expect(request).not.toHaveBeenCalled();
  });

  it('answers 502 with a fixed body when a read fails, never the upstream text', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    request.mockRejectedValue(refusal('INTERNAL_SERVER_ERROR'));
    const res = await get('tok');
    expect(res.status).toBe(502);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(JSON.stringify(await res.json())).not.toContain('INJECTED');
  });
});
