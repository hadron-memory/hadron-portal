/**
 * portal#3131 — every loader that names the impersonated person: trimmed name, else @handle, else neutral words.
 * Never an email or an account id, and never empty: the pages read the same string as "this session is read-only".
 *
 * `locals.user` is exactly what hooks.server.ts builds from an impersonation token (no name, no email), so a
 * loader that names the person from it cannot pass.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ request: vi.fn(), app: { id: 'app-1', urn: 'hrn:app:acme.com:team', name: 'Team', organizationId: null } }));
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: h.request }) }));
vi.mock('$lib/server/guards', () => ({ requireNonConsumer: vi.fn(async () => {}) }));
vi.mock('$lib/server/agent-tasks', async (load) => ({ ...(await load<object>()), loadTasksApp: vi.fn(async () => h.app), loadTaskDetail: vi.fn(async () => ({ id: 't1', appId: 'app-1' })) }));
vi.mock('$lib/server/tickers', async (load) => ({ ...(await load<object>()), loadTicker: vi.fn(async () => ({ id: 'tk-1', app: h.app, channels: [] })) }));

const me = (identity: unknown) => async () => ({ me: identity });
const CASES = [
  ['a name, trimmed', me({ name: '  Ada Lovelace ', handle: 'ada' }), 'Ada Lovelace'],
  ['a handle only', me({ name: '   ', handle: 'ada' }), '@ada'],
  ['neither', me({ name: null, handle: null }), 'another user'],
  ['a null me', me(null), 'another user'],
  ['a failed me', async () => { throw new Error('me is down'); }, 'another user'],
] as const;

const impersonated = () => ({
  token: 'imp-token',
  user: { id: 'target-raw-id', githubUsername: null, email: null, name: null, avatarUrl: null, roles: [] },
  impersonation: { sessionId: 's', actorUserId: 'admin-id', orgId: 'o', expiresAt: Date.now() + 60_000 },
});
const own = () => ({ token: 'tok', user: { id: 'u1', name: 'Me', email: 'me@example.test' }, impersonation: null });

const cookies = { get: () => undefined, set: () => {}, delete: () => {} };
const ev = (locals: object, params: Record<string, string>, path: string) => ({
  locals, params, cookies, setHeaders: () => {}, parent: async () => ({}), url: new URL(`http://localhost${path}`), request: new Request(`http://localhost${path}`), depends: () => {},
}) as never;

type Out = { impersonating: string | null };
const SURFACES: Record<string, (locals: object) => Promise<Out>> = {
  'Waiting on me': async (l) => (await (await import('./questions/+page.server')).load(ev(l, {}, '/app/questions'))) as unknown as Out,
  'App Tickers tab': async (l) => (await (await import('./apps/[appId]/tickers-panel')).loadTickersPanel(true, { request: h.request } as never, 'app-1', l as never))!,
  'App Stops panel': async (l) => (await (await import('./apps/[appId]/stops-panel')).loadStopsPanel(true, { request: h.request } as never, 'app-1', l as never, null))!,
  'App Secrets section': async (l) => (await (await import('./apps/[appId]/secrets-panel')).loadSecretsPanel(true, { request: h.request } as never, 'app-1', l as never, cookies as never, () => {}))!,
  'Secret page': async (l) => (await (await import('./apps/[appId]/secrets/[secretId]/+page.server')).load(ev(l, { appId: 'app-1', secretId: 's1' }, '/x'))) as unknown as Out,
  'Ticker page': async (l) => (await (await import('./apps/[appId]/tickers/[tickerId]/+page.server')).load(ev(l, { appId: 'app-1', tickerId: 'tk-1' }, '/x'))) as unknown as Out,
  'Tasks list': async (l) => (await (await import('./apps/[appId]/tasks/+page.server')).load(ev(l, { appId: 'app-1' }, '/x'))) as unknown as Out,
  'Task page': async (l) => (await (await import('./apps/[appId]/tasks/[taskId]/+page.server')).load(ev(l, { appId: 'app-1', taskId: 't1' }, '/x'))) as unknown as Out,
  'New task': async (l) => (await (await import('./apps/[appId]/tasks/new/+page.server')).load(ev(l, { appId: 'app-1' }, '/x'))) as unknown as Out,
  'App Questions': async (l) => (await (await import('./apps/[appId]/questions/+page.server')).load(ev(l, { appId: 'app-1' }, '/x'))) as unknown as Out,
  'Agent page': async (l) => (await (await import('./agents/[id]/+page.server')).load(ev(l, { id: 'agent-1' }, '/x'))) as unknown as Out,
};

let identity: () => Promise<unknown>;
let identityReads: string[] = [];
beforeEach(() => {
  identityReads = [];
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  h.request.mockReset();
  h.request.mockImplementation(async (query: string) => {
    if (query.includes('query ImpersonatedIdentity')) { identityReads.push(query); return identity(); }
    if (/\bagentTask\(/.test(query)) return { agentTask: { id: 't1', appId: 'app-1', parentTaskId: null, result: null } };
    if (/\bagent\(ref:/.test(query)) return { agent: { id: 'agent-1', urn: 'hrn:agent:acme.com:a', name: 'A', memories: [] } };
    throw new Error('read not modelled here');
  });
});

describe.each(Object.entries(SURFACES))('%s', (_surface, run) => {
  it.each(CASES)('names the impersonated person from %s', async (_case, answer, label) => {
    identity = answer;
    const out = await run(impersonated());
    expect(out.impersonating).toBe(label);
    for (const query of identityReads) expect(query).not.toContain('email');
  });

  it('says nothing, and reads no identity, outside impersonation', async () => {
    identity = async () => { throw new Error('must not be read'); };
    expect((await run(own())).impersonating).toBeNull();
    expect(identityReads).toHaveLength(0);
  });
});
