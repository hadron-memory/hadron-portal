import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OPTIONAL_LIST_TIMEOUT_MS } from '$lib/server/with-timeout';

/**
 * portal#2322 — the banner's isolated, bounded read (roster/+server.ts's
 * contract): a failing or hung read answers `{ kind: 'failed' }` with status
 * 200 — never a throw, never server text — and costs the banner only, never
 * the page. A session-less caller gets the 401. The refused viewer is answered
 * by the GraphQL gate (`hidden`), not re-gated here: no second copy of an
 * authorization rule.
 */
const request = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: (...a: unknown[]) => request(...a) }) }));
import { GET } from './+server';

const call = (locals: Record<string, unknown>) =>
  GET({ params: { appId: 'app-1' }, locals, url: new URL('http://x/app/apps/app-1/team-health') } as never);
const signedIn = { token: 't', user: { id: 'u' } };

beforeEach(() => {
  request.mockReset();
});

describe('GET /app/apps/[appId]/team-health', () => {
  it('answers 401 without a session, and never reads', async () => {
    for (const locals of [{}, { token: 't' }, { user: { id: 'u' } }]) {
      const res = await call(locals);
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ kind: 'failed' });
      expect(res.headers.get('cache-control')).toBe('no-store');
    }
    expect(request).not.toHaveBeenCalled();
  });

  it('answers the read with 200 and no-store', async () => {
    request.mockResolvedValue({ teamHealth: { appId: 'app-1', dark: false, episodeStart: null, windowSeconds: 1800, workers: [] } });
    const res = await call(signedIn);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({
      kind: 'ok',
      value: { appId: 'app-1', dark: false, episodeStart: null, windowSeconds: 1800, workers: [] },
    });
    expect(request).toHaveBeenCalledWith(expect.stringContaining('teamHealth'), { appRef: 'app-1' });
  });

  it('a gate refusal answers hidden with 200 — the viewer is told nothing, not an error', async () => {
    request.mockRejectedValue({ response: { errors: [{ extensions: { code: 'APP_NOT_FOUND' } }] } });
    const res = await call(signedIn);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ kind: 'hidden' });
  });

  it('an outage answers failed with 200, never a throw and never server text', async () => {
    request.mockRejectedValue(new Error('socket hang up'));
    const res = await call(signedIn);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ kind: 'failed' });
  });

  it('bounds a hung read: failed past the optional-list bound, without waiting for the request', async () => {
    // A request that neither settles nor rejects is not covered by the catch
    // above — only the bound answers it (local seat P3: the mutant dropping
    // withTimeout survived the suite). If the bound ever stops applying, this
    // test hangs and fails on the suite timeout.
    vi.useFakeTimers();
    try {
      request.mockReturnValue(new Promise(() => {}));
      const pending = call(signedIn);
      await vi.advanceTimersByTimeAsync(OPTIONAL_LIST_TIMEOUT_MS);
      const res = await pending;
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(await res.json()).toEqual({ kind: 'failed' });
    } finally {
      vi.useRealTimers();
    }
  });
});
