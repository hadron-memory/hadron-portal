/** portal#3091 — the loader reads once, as the caller, and carries who is looking. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WAITING_QUESTIONS_QUERY } from '$lib/server/queries';

const request = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));
beforeEach(() => { request.mockReset(); vi.spyOn(console, 'warn').mockImplementation(() => {}); });

const ev = (locals: Record<string, unknown> = { token: 't', user: { id: 'u1' } }) => ({ locals, url: new URL('http://localhost/app/questions') }) as never;

describe('/app/questions loader', () => {
  it('reads the awaiting questions as the signed-in caller and nothing else', async () => {
    request.mockResolvedValue({ questions: { total: 0, items: [] } });
    const { load } = await import('./+page.server');
    const data = (await load(ev())) as unknown as { waiting: unknown; impersonating: string | null };
    expect(request.mock.calls.map((c) => c[0])).toEqual([WAITING_QUESTIONS_QUERY]);
    expect(data.waiting).toEqual({ kind: 'ok', items: [], total: 0 });
    expect(data.impersonating).toBeNull();
  });
  it('signals an impersonated session so the page can say why the list is empty', async () => {
    request.mockResolvedValue({ questions: { total: 0, items: [] } });
    const { load } = await import('./+page.server');
    const data = (await load(ev({ token: 't', user: { id: 'u2', name: 'Bob' }, impersonation: { id: 'u2' } }))) as unknown as { impersonating: string | null };
    expect(data.impersonating).toBe('Bob');
  });
  it('sends a visitor with no session to sign in', async () => {
    const { load } = await import('./+page.server');
    await expect(load(ev({}))).rejects.toMatchObject({ status: 303 });
    expect(request).not.toHaveBeenCalled();
  });
});
