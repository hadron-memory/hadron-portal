/**
 * #2043 / portal#2217: the server-owned tool-choice decision, as `chatToolChoiceFor` reads it for the AI config test.
 * portal#2994 moved the chat turn to the server, which removed the per-chat read and the suite that pinned this
 * reader through it; these are the same cases, on the reader that remains.
 */
import { expect, it, vi } from 'vitest';
import { chatToolChoiceFor } from './chatToolChoice';

const oldServer = () => Object.assign(new Error('old server'), {
  response: { errors: [{ message: 'Cannot query field "chatToolChoiceFor" on type "Query".', extensions: { code: 'GRAPHQL_VALIDATION_FAILED' } }] as Array<Record<string, unknown>> },
});
const client = (impl: () => Promise<unknown>) => ({ request: vi.fn(impl) }) as never;

it('AUTO is AUTO; null and anything else is forced', async () => {
  expect(await chatToolChoiceFor(client(async () => ({ chatToolChoiceFor: 'AUTO' })), 'anthropic', 'm')).toBe('AUTO');
  expect(await chatToolChoiceFor(client(async () => ({ chatToolChoiceFor: null })), 'anthropic', 'm')).toBe('FORCED');
  expect(await chatToolChoiceFor(client(async () => ({ chatToolChoiceFor: 'SOMETHING' })), 'anthropic', 'm')).toBe('FORCED');
});

it('an older server rejects the query, and only that absence degrades to forced', async () => {
  expect(await chatToolChoiceFor(client(async () => { throw oldServer(); }), 'anthropic', 'm')).toBe('FORCED');
});

it.each(['FORBIDDEN', 'UNAUTHENTICATED', 'INTERNAL_SERVER_ERROR'])('%s is rethrown, never read as absence', async (code) => {
  const failure = Object.assign(new Error('synthetic refusal'), { response: { errors: [{ message: 'nope', extensions: { code } }] } });
  await expect(chatToolChoiceFor(client(async () => { throw failure; }), 'anthropic', 'm')).rejects.toBe(failure);
});

it('a transport failure is not old-server absence', async () => {
  const failure = new Error('synthetic network failure');
  await expect(chatToolChoiceFor(client(async () => { throw failure; }), 'anthropic', 'm')).rejects.toBe(failure);
});

it('a mixed refusal is not swallowed with a missing-field error', async () => {
  const e = oldServer();
  e.response.errors.push({ message: 'Forbidden', extensions: { code: 'FORBIDDEN' } });
  await expect(chatToolChoiceFor(client(async () => { throw e; }), 'anthropic', 'm')).rejects.toBe(e);
});
