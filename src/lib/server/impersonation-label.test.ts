import { describe, expect, it, vi } from 'vitest';
import { impersonationName } from '$lib/impersonation-label';

const request = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));

const { impersonationLabel } = await import('./impersonation-label');
const viewing = () => ({ token: 'imp-token', user: null, impersonation: { sessionId: 's' } }) as unknown as App.Locals;

describe('impersonationName (portal#3131)', () => {
  it.each([
    [{ name: ' Ada ', handle: 'ada' }, 'Ada'],
    [{ name: '', handle: ' ada ' }, '@ada'],
    [{ name: '  ', handle: '  ' }, 'another user'],
    [null, 'another user'],
    // What the banner passes when `me` failed: the token's id and email are never a name.
    [{ id: 'target-raw-id', email: 'ada@example.test', name: null, handle: null }, 'another user'],
  ])('%o is named %s', (person, label) => {
    expect(impersonationName(person)).toBe(label);
  });
});

describe('impersonationLabel', () => {
  it('reads `me` once per request however many panels ask, and again on the next request', async () => {
    request.mockReset().mockResolvedValue({ me: { name: 'Ada', handle: null } });
    const locals = viewing();
    expect(await Promise.all([impersonationLabel(locals), impersonationLabel(locals)])).toEqual(['Ada', 'Ada']);
    expect(request).toHaveBeenCalledTimes(1);
    await impersonationLabel(viewing());
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('logs a failed `me` without the error, which carries the bearer token', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    request.mockReset().mockRejectedValue(Object.assign(new Error('boom imp-token'), { request: { headers: { authorization: 'Bearer imp-token' } } }));
    expect(await impersonationLabel(viewing())).toBe('another user');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]).toHaveLength(1);
    expect(String(warn.mock.calls[0][0])).not.toContain('imp-token');
  });
});
