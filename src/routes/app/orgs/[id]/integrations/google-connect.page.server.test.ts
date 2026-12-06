/**
 * portal#2396 — the `connectGoogle` action: a chained connect sends the hint
 * only from the caller's own held rows, never probes, and never shows a raw
 * refusal body. Server contract: hadron-server#2948 (`invalid_account_hint`).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$env/dynamic/private', () => ({ env: {} }));
vi.mock('$env/dynamic/public', () => ({ env: {} }));
const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));
vi.mock('$lib/server/guards', () => ({ requireNonConsumer: vi.fn().mockResolvedValue(undefined) }));

function conn(over: Record<string, unknown> = {}) {
  return {
    id: 'c1', organizationId: 'org-1', userId: 'u1', provider: 'gmail',
    mailboxEmail: 'ada@example.com', displayName: null, syncEnabled: true,
    syncStatus: 'OK', lastSyncAt: null, lastError: null, createdAt: '', updatedAt: '',
    ...over,
  };
}

async function run(fields: Record<string, string>, held: unknown[] = [conn()]) {
  mockRequest.mockResolvedValue({ organization: { id: 'org-1', exchangeConnections: held } });
  const { actions } = await import('./+page.server');
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return (actions as Record<string, (e: unknown) => Promise<unknown>>).connectGoogle({
    request: { formData: async () => fd },
    params: { id: 'org-1' },
    locals: { token: 'test-token', user: { id: 'u1' } },
  });
}
async function redirected(p: Promise<unknown>) {
  try { await p; } catch (e) { return e as { status: number; location: string }; }
  throw new Error('expected a redirect');
}
function mockStart(res: unknown) {
  const f = vi.fn().mockResolvedValue(res);
  vi.stubGlobal('fetch', f);
  return f;
}
const ok = { ok: true, status: 200, json: async () => ({ nonce: 'N1' }) };
const bodyOf = (f: ReturnType<typeof vi.fn>) => JSON.parse(f.mock.calls[0][1].body as string);

beforeEach(() => { mockRequest.mockReset(); });
afterEach(() => { vi.unstubAllGlobals(); });

describe('connectGoogle', () => {
  it('chains a connect for a held account: sends that row\'s address as accountHint', async () => {
    const f = mockStart(ok);
    const r = await redirected(run({ provider: 'google-cal', account: 'ada@example.com' }));
    expect(f.mock.calls[0][0]).toBe('http://localhost:4000/auth/google-cal/start');
    expect(bodyOf(f)).toEqual({
      orgId: 'org-1', redirect: '/app/orgs/org-1/integrations', accountHint: 'ada@example.com',
    });
    expect(f.mock.calls[0][1].headers.authorization).toBe('Bearer test-token');
    expect(r.status).toBe(303);
    expect(r.location).toBe('http://localhost:4000/auth/google-cal?nonce=N1');
  });

  it('is a plain connect, with no accountHint key at all, when no account is chosen', async () => {
    const f = mockStart(ok);
    await redirected(run({ provider: 'gmail' }, []));
    expect(bodyOf(f)).toEqual({ orgId: 'org-1', redirect: '/app/orgs/org-1/integrations' });
    expect('accountHint' in bodyOf(f)).toBe(false);
  });

  it('refuses an account the caller does not hold, before any start request', async () => {
    const f = mockStart(ok);
    for (const held of [
      [conn({ userId: 'someone-else' })],
      [conn({ organizationId: 'org-2' })],
      [],
    ]) {
      const r = await run({ provider: 'gmail', account: 'ada@example.com' }, held);
      expect(r).toMatchObject({ status: 400, data: { googleConnect: { state: 'unknown-account' } } });
    }
    const typed = await run({ provider: 'gmail', account: 'typed@example.com' });
    expect(typed).toMatchObject({ status: 400 });
    expect(f).not.toHaveBeenCalled();
  });

  it('refuses a provider that is not a Google service, before any start request', async () => {
    const f = mockStart(ok);
    for (const provider of ['ms-exchange', 'microsoft', '', '../x']) {
      const r = await run({ provider });
      expect(r).toMatchObject({ status: 400 });
    }
    expect(f).not.toHaveBeenCalled();
  });

  it('renders invalid_account_hint as one typed state, tries once, and leaks no body', async () => {
    const f = mockStart({
      ok: false, status: 400, json: async () => ({ error: 'invalid_account_hint' }),
      text: async () => '{"error":"invalid_account_hint"}',
    });
    const r = await run({ provider: 'google-drive', account: 'ada@example.com' });
    expect(f).toHaveBeenCalledTimes(1);
    expect(r).toMatchObject({ status: 400, data: { googleConnect: { state: 'invalid-hint', provider: 'google-drive' } } });
    expect(JSON.stringify(r)).not.toContain('invalid_account_hint');
  });

  it('reports any other refusal as a generic start failure with the upstream status', async () => {
    mockStart({ ok: false, status: 403, json: async () => ({ error: 'secret detail' }) });
    const r = await run({ provider: 'gmail' }, []);
    expect(r).toMatchObject({ status: 403, data: { googleConnect: { state: 'start-failed', provider: 'gmail' } } });
    expect(JSON.stringify(r)).not.toContain('secret detail');
  });

  it('reports an unreachable server as a typed state', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ECONNRESET')));
    const r = await run({ provider: 'gmail' }, []);
    expect(r).toMatchObject({ status: 500, data: { googleConnect: { state: 'unreachable' } } });
  });

  it('refuses a success response without a usable nonce instead of redirecting', async () => {
    for (const json of [{}, { nonce: '' }, { nonce: 42 }, null]) {
      mockStart({ ok: true, status: 200, json: async () => json });
      const r = await run({ provider: 'gmail' }, []);
      expect(r).toMatchObject({ status: 500, data: { googleConnect: { state: 'start-failed', provider: 'gmail' } } });
    }
  });

  // portal#3028 item 4: encodeURIComponent throws URIError on a lone surrogate. It ran outside the guard, so the
  // action threw and the reader got the error page instead of the hub's start-failed state.
  it('stops on a malformed nonce with start-failed: no redirect, no repair', async () => {
    for (const nonce of ['ab\uD800', '\uDC00x']) {
      mockStart({ ok: true, status: 200, json: async () => ({ nonce }) });
      const r = await run({ provider: 'gmail' }, []);
      expect(r).toMatchObject({ status: 500, data: { googleConnect: { state: 'start-failed', provider: 'gmail' } } });
    }
  });

  it('turns a failed lookup of the caller\'s rows into a typed state with no start request', async () => {
    const f = mockStart(ok);
    mockRequest.mockReset();
    mockRequest.mockRejectedValue(new Error('boom'));
    const { actions } = await import('./+page.server');
    const fd = new FormData();
    fd.set('provider', 'gmail'); fd.set('account', 'ada@example.com');
    const r = await (actions as Record<string, (e: unknown) => Promise<unknown>>).connectGoogle({
      request: { formData: async () => fd }, params: { id: 'org-1' },
      locals: { token: 't', user: { id: 'u1' } },
    });
    expect(r).toMatchObject({ status: 500, data: { googleConnect: { state: 'start-failed', provider: 'gmail' } } });
    expect(f).not.toHaveBeenCalled();
  });

  it('turns an unreadable success body into start-failed, not unreachable', async () => {
    mockStart({ ok: true, status: 200, json: async () => { throw new SyntaxError('bad json'); } });
    const r = await run({ provider: 'gmail' }, []);
    expect(r).toMatchObject({ status: 500, data: { googleConnect: { state: 'start-failed', provider: 'gmail' } } });
  });

  it('lets an org the caller cannot see surface as the page\'s own 404, not a hub state', async () => {
    mockStart(ok);
    mockRequest.mockReset();
    mockRequest.mockResolvedValue({ organization: null });
    const { actions } = await import('./+page.server');
    const fd = new FormData();
    fd.set('provider', 'gmail'); fd.set('account', 'ada@example.com');
    await expect((actions as Record<string, (e: unknown) => Promise<unknown>>).connectGoogle({
      request: { formData: async () => fd }, params: { id: 'org-1' },
      locals: { token: 't', user: { id: 'u1' } },
    })).rejects.toMatchObject({ status: 404 });
  });
});
