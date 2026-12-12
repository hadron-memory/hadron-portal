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
    request.mockResolvedValue({ questions: { total: 0, items: [] }, me: { name: 'Bob', handle: null } });
    const { load } = await import('./+page.server');
    const data = (await load(ev({ token: 't', user: { id: 'u2' }, impersonation: { id: 'u2' } }))) as unknown as { impersonating: string | null };
    expect(data.impersonating).toBe('Bob');
  });
  it('never hands an impersonated user’s id to the page', async () => {
    request.mockResolvedValue({ questions: { total: 0, items: [] } });
    const { load } = await import('./+page.server');
    const data = (await load(ev({ token: 't', user: { id: 'u2' }, impersonation: { id: 'u2' } }))) as unknown as { impersonating: string | null };
    expect(data.impersonating).toBe('another user');
  });
  it('answers and undoes through actions that name the question in the form and hand it back with its ref', async () => {
    const { actions } = await import('./+page.server');
    for (const [name, field] of [['answerQuestion', 'answerQuestion'], ['retractQuestionAnswer', 'retractQuestionAnswer']] as const) {
      request.mockReset();
      request.mockResolvedValue({ [field]: { id: 'q1' } });
      const body = new FormData();
      body.set('ref', 'hrn:node:acme.com:m:q1');
      body.set('revision', '3');
      body.set('optionKey', 'A');
      const out = await actions[name]({ request: new Request('http://localhost/app/questions', { method: 'POST', body }), params: {}, locals: { token: 't' }, url: new URL('http://localhost/app/questions') } as never);
      expect(request.mock.calls[0][1]).toMatchObject({ ref: 'hrn:node:acme.com:m:q1' });
      expect(out).toMatchObject({ ok: true, ref: 'hrn:node:acme.com:m:q1', question: { id: 'q1' } });
    }
  });
  it('a refusal names the question it was raised on', async () => {
    const { actions } = await import('./+page.server');
    const body = new FormData();
    body.set('ref', 'hrn:node:acme.com:m:q1');
    body.set('optionKey', 'A');
    const out = await actions.answerQuestion({ request: new Request('http://localhost/app/questions', { method: 'POST', body }), params: {}, locals: { token: 't' }, url: new URL('http://localhost/app/questions') } as never);
    expect(out).toMatchObject({ status: 400, data: { ref: 'hrn:node:acme.com:m:q1' } });
    expect(request).not.toHaveBeenCalled();
  });
  it('sends a visitor with no session to sign in', async () => {
    const { load } = await import('./+page.server');
    await expect(load(ev({}))).rejects.toMatchObject({ status: 303 });
    expect(request).not.toHaveBeenCalled();
  });
});
