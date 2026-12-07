/**
 * portal#1963: the chat's AI config choice goes with startChat (hadron-server#3957,
 * hrn:node:hadronmemory.com:specs:cor:dmo:050:10), and the server stores it with the chat.
 *
 *  - a choice the user made is sent as `aiConfigChoice` and stored by the server;
 *  - with no choice made, the key is OMITTED: the chat behaves as today;
 *  - a refused choice is one fixed message; a malformed one is refused before anything is written.
 *
 * portal#2994: the server now runs every turn with the chat's own config (`runChatTurn`), so the portal resolves no
 * config at all, and the resolution half of this suite (which config the PORTAL ran, BLIND F1/F2) went with it.
 * `runChatTurn` takes no choice, so a choice is made at start only (#2994 C1): the turn route sends none.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RUN_CHAT_TURN_MUTATION, START_CHAT_MUTATION } from '$lib/server/queries';
import { __resetRateLimit } from '$lib/server/rate-limit';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));

type Vars = Record<string, unknown>;
const callsOf = (doc: string) => mockRequest.mock.calls.filter((c) => c[0] === doc).map((c) => (c[1] ?? {}) as Vars);

const notOwned = () => Object.assign(new Error('AI service config "cfg-x" not found'), {
  response: { errors: [{ message: 'AI service config "cfg-x" not found', extensions: { code: 'AiServiceConfigNotFoundError' } }] },
});

function setup(o: { refuseChoice?: boolean } = {}) {
  mockRequest.mockImplementation(async (doc: string, vars: Vars) => {
    if (o.refuseChoice && doc === START_CHAT_MUTATION && vars.aiConfigChoice) throw notOwned();
    if (doc === START_CHAT_MUTATION) {
      return { startChat: { chatId: 'chat-1', systemMessage: 'sys', tools: null, conversationName: 'c', stageName: 's' } };
    }
    if (doc === RUN_CHAT_TURN_MUTATION) {
      return { runChatTurn: { turnId: 't', state: 'APPLIED', replayed: false, errorCode: null, assistantMessageId: 'm', response: { displayMessage: 'hello', stageTransitioned: false, newStageName: null, conversationHandoff: null, chatEnded: false, onTrack: true, offTrackReason: null, conversationCompleted: null, detourReturned: false, rejectedNextStage: null, routingSkipped: false } } };
    }
    throw new Error(`unexpected operation: ${String(doc).slice(0, 50)}`);
  });
}

function ev(body: unknown) {
  return {
    request: new Request('http://test/api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body && typeof body === 'object' && 'chatId' in body ? body : { appId: 'app-1', ...(body as object) }) }),
    locals: { token: 'test-token', user: { id: 'u1' } },
  } as never;
}
const start = async (body: Vars) => (await import('./start/+server')).POST(ev(body));
const turn = async (body: Vars) => (await import('./turn/+server')).POST(ev(body));

beforeEach(() => {
  mockRequest.mockReset();
  __resetRateLimit();
  setup();
});

describe('portal#1963 /start', () => {
  it('sends the chosen config id with startChat', async () => {
    const res = await start({ agentId: 'agent-1', appId: 'app-1', aiConfigChoice: 'cfg-fast' });
    expect(res.status).toBe(200);
    expect(callsOf(START_CHAT_MUTATION)).toEqual([
      { agentRef: 'agent-1', appRef: 'app-1', conversationName: null, scope: 'private', aiConfigChoice: 'cfg-fast' },
    ]);
  });

  it('sends default as a choice when default was chosen', async () => {
    await start({ agentId: 'agent-1', appId: 'app-1', aiConfigChoice: 'default' });
    expect(callsOf(START_CHAT_MUTATION)[0].aiConfigChoice).toBe('default');
  });

  it('with no choice made, aiConfigChoice is OMITTED (as today)', async () => {
    await start({ agentId: 'agent-1', appId: 'app-1' });
    expect('aiConfigChoice' in callsOf(START_CHAT_MUTATION)[0]).toBe(false);
  });

  it('a choice the server refuses at start shows one fixed message', async () => {
    setup({ refuseChoice: true });
    const res = await start({ agentId: 'agent-1', appId: 'app-1', aiConfigChoice: 'cfg-x' });
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.code).toBe('configChoiceUnavailable');
    expect(JSON.stringify(body)).not.toContain('cfg-x');
  });

  it('refuses a choice that is not a string, before anything is written', async () => {
    const res = await start({ agentId: 'agent-1', appId: 'app-1', aiConfigChoice: { id: 'x' } });
    expect(res.status).toBe(400);
    expect(callsOf(START_CHAT_MUTATION)).toHaveLength(0);
  });
});

describe('portal#1963 /turn (portal#2994 C1)', () => {
  it('a turn sends no choice: runChatTurn takes none, so the chat keeps the one it started with', async () => {
    const res = await turn({ agentId: 'agent-1', chatId: 'chat-1', userMessage: 'hi', appId: 'app-1', aiConfigChoice: 'cfg-smart', clientKey: 'k1' });
    expect(res.status).toBe(200);
    expect(callsOf(RUN_CHAT_TURN_MUTATION)).toEqual([{ chatId: 'chat-1', userMessage: 'hi', clientKey: 'k1' }]);
  });
});
