/**
 * portal#3091 — the "Waiting on me" read and its writes. The server judges everything (awaitingMe lists only OPEN
 * questions the caller decides, nothing to an impersonated session); the portal maps the refusals it is given.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ClientError } from 'graphql-request';
import { ANSWER_QUESTION_MUTATION, RETRACT_QUESTION_ANSWER_MUTATION, WAITING_QUESTIONS_QUERY } from '$lib/server/queries';
import { answerWaitingQuestion, readWaitingQuestions, retractWaitingAnswer, WAITING_LIMIT } from '$lib/server/waiting-questions';

const request = vi.fn();
const client = { request } as never;
beforeEach(() => { request.mockReset(); vi.spyOn(console, 'warn').mockImplementation(() => {}); });

const gqlError = (code: string) => new ClientError({ errors: [{ message: 'server prose', extensions: { code } }] as never, status: 200, headers: new Headers() } as never, { query: '' });
const q = (over: Record<string, unknown> = {}) => ({
  id: 'q1', urn: 'hrn:node:acme.com:m:q1', code: 'Q1', title: 'Which?', state: 'OPEN', revSeq: 3, options: [],
  node: { memory: { id: 'mem1', appId: 'a1', app: { id: 'a1', name: 'Team', urn: 'hrn:app:acme.com:team' } } },
  ...over,
});
const viewer = { id: 'u1', impersonating: false };

describe('readWaitingQuestions', () => {
  it('asks for the caller’s awaiting questions in the server’s portal order, capped at the server’s page', async () => {
    request.mockResolvedValue({ questions: { total: 1, items: [q()] } });
    await readWaitingQuestions(client, viewer);
    expect(request).toHaveBeenCalledWith(WAITING_QUESTIONS_QUERY, { limit: WAITING_LIMIT, sort: 'PORTAL_DEFAULT' });
    expect(WAITING_QUESTIONS_QUERY).toContain('awaitingMe: true');
    expect(WAITING_LIMIT).toBe(200);
  });
  it('returns rows with who is looking and the App each came from', async () => {
    request.mockResolvedValue({ questions: { total: 2, items: [q(), q({ id: 'q2', node: { memory: { id: 'm2', appId: null, app: null } } }), ] } });
    const r = await readWaitingQuestions(client, { id: 'u1', impersonating: false });
    expect(r.kind).toBe('ok');
    if (r.kind !== 'ok') return;
    expect(r.total).toBe(2);
    expect(r.items.map((i) => [i.id, i.viewerId, i.impersonating, i.appId, i.app?.name ?? null])).toEqual([['q1', 'u1', false, 'a1', 'Team'], ['q2', 'u1', false, null, null]]);
  });
  it('keeps the App id when the App itself is not readable, so the page does not call it "No App"', async () => {
    request.mockResolvedValue({ questions: { total: 1, items: [q({ node: { memory: { id: 'm', appId: 'a9', app: null } } })] } });
    const r = await readWaitingQuestions(client, viewer);
    expect(r.kind === 'ok' && [r.items[0].appId, r.items[0].app]).toEqual(['a9', null]);
  });
  it('a log too large to filter is its own outcome, never an empty list', async () => {
    request.mockRejectedValue(gqlError('QUESTION_LOG_TOO_LARGE_FOR_FILTER'));
    expect(await readWaitingQuestions(client, viewer)).toEqual({ kind: 'too-large' });
  });
  it('any other failure is a failure, never an empty list', async () => {
    request.mockRejectedValue(new Error('boom'));
    expect(await readWaitingQuestions(client, viewer)).toEqual({ kind: 'failed' });
  });
});

const ctx = (form: Record<string, string>, over: Record<string, unknown> = {}) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(form)) fd.set(k, v);
  return { request: { formData: async () => fd }, params: {}, locals: { token: 't' }, url: new URL('http://localhost/app/questions'), ...over } as never;
};

describe('answering from the list', () => {
  it('answers the question the form names, at the revision shown, and hands back the updated question', async () => {
    request.mockResolvedValue({ answerQuestion: q({ state: 'DECIDED', revSeq: 4 }) });
    const r = await answerWaitingQuestion(ctx({ ref: 'hrn:node:acme.com:m:q1', optionKey: 'A', revision: '3' }), () => client);
    expect(request).toHaveBeenCalledWith(ANSWER_QUESTION_MUTATION, expect.objectContaining({ ref: 'hrn:node:acme.com:m:q1', expectedRevision: 3 }));
    expect(r).toMatchObject({ kind: 'answerQuestion', ok: true, question: { id: 'q1', state: 'DECIDED', revSeq: 4 } });
  });
  it('takes the answer back the same way', async () => {
    request.mockResolvedValue({ retractQuestionAnswer: q({ revSeq: 5 }) });
    const r = await retractWaitingAnswer(ctx({ ref: 'hrn:node:acme.com:m:q1', revision: '4' }), () => client);
    expect(request).toHaveBeenCalledWith(RETRACT_QUESTION_ANSWER_MUTATION, expect.objectContaining({ ref: 'hrn:node:acme.com:m:q1', expectedRevision: 4 }));
    expect(r).toMatchObject({ kind: 'retractQuestionAnswer', ok: true, question: { revSeq: 5 } });
  });
  it('a form that names no question makes no request', async () => {
    const r = await answerWaitingQuestion(ctx({ optionKey: 'A', revision: '3' }), () => client);
    expect(request).not.toHaveBeenCalled();
    expect(r).toMatchObject({ status: 400 });
  });
  it.each([
    ['NODE_WRITE_CONFLICT', 409, true, 'changed since you opened it'],
    ['QUESTION_NOT_DECIDER', 403, false, 'Only one of this question'],
    ['QUESTION_WITHDRAWN', 409, true, 'withdrawn'],
    ['QUESTION_UNKNOWN_OPTION', 409, true, 'no longer part'],
    ['QUESTION_IMPERSONATION_REFUSED', 403, false, 'impersonating'],
  ])('%s is refused with the portal’s own text, and says whether to reload', async (code, status, reload, text) => {
    request.mockRejectedValue(gqlError(code));
    const r = (await answerWaitingQuestion(ctx({ ref: 'x', optionKey: 'A', revision: '3' }), () => client)) as unknown as { status: number; data: { error: string; reload: boolean } };
    expect([r.status, r.data.reload]).toEqual([status, reload]);
    expect(r.data.error).toContain(text);
    expect(r.data.error).not.toContain('server prose');
  });
  it.each(['NODE_WRITE_CONFLICT', 'SOMETHING_NEW'])('a %s refusal names the question it was raised on', async (code) => {
    request.mockRejectedValue(gqlError(code));
    const r = await answerWaitingQuestion(ctx({ ref: 'x', optionKey: 'A', revision: '3' }), () => client);
    expect(r).toMatchObject({ data: { ref: 'x' } });
    // Only a known refusal carries its code.
    expect((r as unknown as { data: { code?: string } }).data.code).toBe(code === 'NODE_WRITE_CONFLICT' ? code : undefined);
  });
  it('a known refusal carries its code, so the list can tell a conflict from the rest', async () => {
    request.mockRejectedValue(gqlError('NODE_WRITE_CONFLICT'));
    const r = await answerWaitingQuestion(ctx({ ref: 'x', optionKey: 'A', revision: '3' }), () => client);
    expect(r).toMatchObject({ data: { code: 'NODE_WRITE_CONFLICT' } });
  });
  it('an impersonated session never reaches the server', async () => {
    const r = await answerWaitingQuestion(ctx({ ref: 'x', optionKey: 'A', revision: '3' }, { locals: { token: 't', impersonation: { id: 'u2' } } }), () => client);
    expect(request).not.toHaveBeenCalled();
    // The refusal names its question, so the list shows it on that row and no other.
    expect(r).toMatchObject({ status: 403, data: { ref: 'x' } });
  });
});
