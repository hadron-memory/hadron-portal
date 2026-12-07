/**
 * portal#2065 (S8 of the Know Yourself engine, hadron-server#3850): the portal side of the goal_reached
 * contract, bound at the gate in the issue's "Contract bound at the gate" B1-B9.
 *
 *  4b  the turn selects and returns the four new result fields;
 *  4d  the chat list selects completedConversations;
 *  B4  ENTRY_CONDITION_FAILED at start has its own fixed message per messageId, generic for an unknown id.
 *
 * portal#2994 moved the turn to the server (`runChatTurn`): forwarding goal_reached (4a) is the server's respond step
 * now, a refused-routing partial turn (4e / B3) comes back as a returned FAILED with its errorCode (pinned in
 * server-turn-2994.test.ts), and no welcome turn runs at /start (W1), so the welcome describe (LOCAL F1/F2) went too.
 *
 * Real routes; only the GraphQL transport is replaced.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MY_CHATS_QUERY, RUN_CHAT_TURN_MUTATION, START_CHAT_MUTATION } from '$lib/server/queries';
import { __resetRateLimit } from '$lib/server/rate-limit';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));

const RESPONSE = {
  displayMessage: 'done',
  stageTransitioned: false,
  newStageName: null,
  conversationHandoff: null,
  chatEnded: false,
  onTrack: true,
  offTrackReason: null,
  conversationCompleted: null,
  detourReturned: false,
  rejectedNextStage: null,
  routingSkipped: false,
};
let RESPONSE_NOW: Record<string, unknown>;

function setup() {
  mockRequest.mockImplementation(async (doc: string) => {
    if (doc === RUN_CHAT_TURN_MUTATION) {
      return { runChatTurn: { turnId: 't1', state: 'APPLIED', replayed: false, errorCode: null, assistantMessageId: 'm1', response: RESPONSE_NOW } };
    }
    throw new Error(`unexpected operation: ${String(doc).slice(0, 50)}`);
  });
}
const post = (body: unknown) =>
  new Request('http://localhost/api/agent-chat/x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const ev = (body: unknown) => ({ request: post(body), locals: { token: 't', user: { id: 'u1' } } }) as never;
const turn = async () => (await import('./turn/+server')).POST(ev({ agentId: 'a', appId: 'app-1', chatId: 'c', userMessage: 'hi', clientKey: 'k1' }));

beforeEach(() => {
  mockRequest.mockReset();
  __resetRateLimit();
  RESPONSE_NOW = { ...RESPONSE };
  setup();
});
afterEach(() => vi.restoreAllMocks());

describe('portal#2065 4b: the turn selects and returns the new result fields', () => {
  it('RUN_CHAT_TURN_MUTATION selects conversationCompleted, detourReturned, rejectedNextStage and routingSkipped', () => {
    for (const field of ['conversationCompleted', 'detourReturned', 'rejectedNextStage', 'routingSkipped']) {
      expect(RUN_CHAT_TURN_MUTATION).toMatch(new RegExp(`\\b${field}\\b`));
    }
  });

  it('runChatTurn returns them to the page', async () => {
    RESPONSE_NOW = { ...RESPONSE, conversationCompleted: 'intro', detourReturned: true, rejectedNextStage: 'nope', routingSkipped: false, stageTransitioned: true, newStageName: 'back', conversationHandoff: 'main' };
    const body = await (await turn()).json();
    expect(body).toMatchObject({ conversationCompleted: 'intro', detourReturned: true, rejectedNextStage: 'nope', routingSkipped: false, stageTransitioned: true, newStageName: 'back', conversationHandoff: 'main' });
  });

  it('routingSkipped is logged once with the chat id and the flag only, and shows nothing to the reader (B5)', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    RESPONSE_NOW = { ...RESPONSE, routingSkipped: true, displayMessage: 'secret reply text' };
    await turn();
    const logged = JSON.stringify(info.mock.calls);
    expect(info).toHaveBeenCalledTimes(1);
    expect(logged).toContain('routingSkipped');
    expect(info.mock.calls[0][1]).toBe(JSON.stringify({ chatId: 'c', routingSkipped: true }));
    expect(logged).not.toContain('secret reply text');
    info.mockClear();
    RESPONSE_NOW = { ...RESPONSE };
    await turn();
    expect(info).not.toHaveBeenCalled();
  });
});

describe('portal#2065 4d: resume carries the done list', () => {
  it('MY_CHATS_QUERY selects completedConversations', () => {
    expect(MY_CHATS_QUERY).toMatch(/\bcompletedConversations\b/);
  });
});

describe('portal#2065 B4: ENTRY_CONDITION_FAILED at start', () => {
  const SENTINEL = 'sentinel-fact-value';
  const failure = (messageId?: string) => ({
    response: { errors: [{ message: `cannot evaluate ${SENTINEL}`, extensions: { code: 'ENTRY_CONDITION_FAILED', reason: SENTINEL, detail: SENTINEL, ...(messageId ? { messageId } : {}) } }] },
  });
  async function start(err: unknown) {
    mockRequest.mockImplementation(async (doc: string) => {
      if (doc === START_CHAT_MUTATION) throw err;
      throw new Error('unexpected');
    });
    const res = await (await import('./start/+server')).POST(ev({ agentId: 'agent-1', appId: 'app-1' }));
    return { res, text: await res.text() };
  }

  it.each([
    ['chat-start.error.memory_encrypted_no_key', 'startMemoryEncryptedNoKey'],
    ['chat-start.error.memory_unreadable', 'startMemoryUnreadable'],
    ['chat-start.error.invalid_condition', 'startInvalidCondition'],
    ['chat-start.error.type_mismatch', 'startTypeMismatch'],
  ])('%s gets its own fixed message in the 409 class, never the generic failure', async (messageId, code) => {
    const { res, text } = await start(failure(messageId));
    expect(res.status).toBe(409);
    const body = JSON.parse(text);
    expect(body.code).toBe(code);
    expect(body.error).not.toBe('Chat request failed. Please try again.');
    expect(text).not.toContain(SENTINEL);
  });

  it('an unknown messageId, or none, gets the generic "can\'t start right now" copy, still 409', async () => {
    for (const id of ['chat-start.error.brand_new', undefined]) {
      const { res, text } = await start(failure(id));
      expect(res.status).toBe(409);
      const body = JSON.parse(text);
      expect(body.code).toBe('startUnavailable');
      expect(body.error).toMatch(/can.t start right now/i);
      expect(text).not.toContain(SENTINEL);
    }
  });

  it('another code carrying one of these messageIds stays the generic failure', async () => {
    const err = { response: { errors: [{ message: 'x', extensions: { code: 'SOMETHING_ELSE', messageId: 'chat-start.error.memory_unreadable' } }] } };
    const { res, text } = await start(err);
    expect(res.status).toBe(500);
    expect(JSON.parse(text).code ?? 'failed').not.toBe('startMemoryUnreadable');
  });
});
