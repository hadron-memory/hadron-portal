/**
 * portal#2994 — the portal's chat callers run a turn and a judge through the server's `runChatTurn` /
 * `judgeChatReply` (hadron-server#1418, hrn:node:hadronmemory.com:specs:cor:cht:020:01) and never resolve a decrypted
 * key or call a provider SDK themselves.
 *
 * Only the GraphQL client is faked; everything between the route and it is the real portal code. The "fake provider"
 * is a spy on the SDK layer (`ai` and the portal's own SDK wrapper): any call to it fails the pin.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetRateLimit } from '$lib/server/rate-limit';
import { asTesterManager } from '$lib/test/tester-manage';

const sdkCalls: string[] = [];
vi.mock('ai', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('ai');
  return {
    ...actual,
    generateText: (..._a: unknown[]) => { sdkCalls.push('generateText'); throw new Error('provider SDK called'); },
    streamText: (..._a: unknown[]) => { sdkCalls.push('streamText'); throw new Error('provider SDK called'); },
  };
});
vi.mock('$lib/server/llm/agentChatLlm.js', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('$lib/server/llm/agentChatLlm.js');
  return {
    ...actual,
    callAgentChatLlm: (..._a: unknown[]) => { sdkCalls.push('callAgentChatLlm'); throw new Error('provider SDK called'); },
    createLanguageModel: (..._a: unknown[]) => { sdkCalls.push('createLanguageModel'); throw new Error('provider SDK called'); },
  };
});

type Call = { op: string; vars: Record<string, unknown> };
const calls: Call[] = [];
let handlers: Record<string, (vars: Record<string, unknown>) => unknown> = {};

/** The operation a request runs: the first field selected in its body. */
function opOf(query: string): string {
  const body = query.slice(query.indexOf('{') + 1);
  return /([A-Za-z_][A-Za-z0-9_]*)/.exec(body)?.[1] ?? '?';
}
const raw = vi.fn(async (query: string, vars: Record<string, unknown> = {}) => {
  const op = opOf(query);
  calls.push({ op, vars });
  const h = handlers[op];
  if (!h) throw new Error(`unexpected operation ${op}`);
  return h(vars);
});
vi.mock('$lib/server/api', () => ({
  gqlClient: () => ({ request: (q: string, v?: unknown) => asTesterManager(raw as never, { visibleAgentIds: ['a'] })(q, v) }),
}));

const ops = () => calls.map((c) => c.op);
const DECRYPTING = ['resolveAIConfig', 'agentAIConfig', 'sendChatMessage', 'processChatResponse', 'saveChatSummary'];

function gqlRefusal(code: string, extensions: Record<string, unknown> = {}) {
  return Object.assign(new Error('refused sentinel-server-prose'), {
    response: { errors: [{ message: 'refused sentinel-server-prose', extensions: { code, ...extensions } }] },
  });
}
const response = (over: Record<string, unknown> = {}) => ({
  displayMessage: 'Hello from the server',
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
  ...over,
});
const applied = (over: Record<string, unknown> = {}) => ({
  runChatTurn: { turnId: 'turn-1', state: 'APPLIED', replayed: false, errorCode: null, assistantMessageId: 'msg-1', response: response(), ...over },
});
const startChat = () => ({
  startChat: { chatId: 'chat-1', systemMessage: 'sys', tools: null, conversationName: 'welcome', stageName: 'hello' },
});

const post = (path: string, body: unknown) =>
  new Request(`http://localhost/api/agent-chat/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

async function turnRoute(body: Record<string, unknown>) {
  const { POST } = await import('./turn/+server');
  const res = await POST({ request: post('turn', body), locals: { token: 't' } } as never);
  return { res, body: JSON.parse(await res.text()) as Record<string, unknown> };
}
const TURN = { agentId: 'a', chatId: 'chat-1', userMessage: 'hi', appId: 'app-1', clientKey: 'key-1' };

beforeEach(() => {
  calls.length = 0;
  sdkCalls.length = 0;
  handlers = {};
  raw.mockClear();
  __resetRateLimit();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('turn route: the server runs the turn', () => {
  it('sends runChatTurn with the chat, the message and the client\'s key; no key resolution, no SDK call', async () => {
    handlers.runChatTurn = () => applied();
    const { res, body } = await turnRoute(TURN);
    expect(res.status).toBe(200);
    expect(body.assistantMessage).toBe('Hello from the server');
    expect(body.assistantMessageId).toBe('msg-1');
    expect(calls.filter((c) => c.op === 'runChatTurn')).toEqual([
      { op: 'runChatTurn', vars: { chatId: 'chat-1', userMessage: 'hi', clientKey: 'key-1' } },
    ]);
    for (const op of DECRYPTING) expect(ops()).not.toContain(op);
    expect(sdkCalls).toEqual([]);
  });

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['over 200 characters', 'k'.repeat(201)],
    ['not a string', 7],
  ])('a clientKey that is %s is refused 400 before anything is sent', async (_n, clientKey) => {
    handlers.runChatTurn = () => applied();
    const { res } = await turnRoute({ ...TURN, clientKey });
    expect(res.status).toBe(400);
    expect(calls).toEqual([]);
  });

  // Blind review on #3052 (B4): valid JSON that isn't a body, or a field of the wrong type, never reaches GraphQL.
  it.each([
    ['null', null],
    ['an array', [TURN]],
    ['a string', 'hi'],
  ])('a JSON body that is %s is refused 400 before anything is sent', async (_n, raw) => {
    handlers.runChatTurn = () => applied();
    const { POST } = await import('./turn/+server');
    const res = await POST({ request: post('turn', raw), locals: { token: 't' } } as never);
    expect(res.status).toBe(400);
    expect(calls).toEqual([]);
  });

  it.each([
    ['chatId', { chatId: { id: 'chat-1' } }],
    ['chatId', { chatId: 7 }],
    ['userMessage', { userMessage: ['hi'] }],
    ['userMessage', { userMessage: true }],
    ['agentId', { agentId: 1 }],
  ])('the field %s with a value of the wrong type is refused 400 before anything is sent', async (_field, over) => {
    handlers.runChatTurn = () => applied();
    const { res } = await turnRoute({ ...TURN, ...over });
    expect(res.status).toBe(400);
    expect(calls).toEqual([]);
  });

  it('a body with no clientKey (a page loaded before #2994) is told to reload, in words', async () => {
    const { res, body } = await turnRoute({ ...TURN, clientKey: undefined });
    expect(res.status).toBe(400);
    expect(body.code).toBe('pageOutdated');
    expect(body.error).toMatch(/out of date\. Reload it/);
  });

  it('a replay of the same key is one runChatTurn with that key; the stored reply is shown', async () => {
    handlers.runChatTurn = () => applied({ replayed: true });
    const first = await turnRoute(TURN);
    const second = await turnRoute(TURN);
    expect(first.body.assistantMessage).toBe('Hello from the server');
    expect(second.body.assistantMessage).toBe('Hello from the server');
    expect(calls.map((c) => c.vars.clientKey)).toEqual(['key-1', 'key-1']);
    expect(sdkCalls).toEqual([]);
  });

  it('an APPLIED replay with a null response (memory encrypted since) is a reload, not a failure', async () => {
    handlers.runChatTurn = () => applied({ replayed: true, response: null });
    const { res, body } = await turnRoute(TURN);
    expect(res.status).toBe(409);
    expect(body.partialTurn).toBe(true);
    expect(body.code).toBe('turnReload');
  });
});

describe('turn route: thrown refusals (nothing written) each read differently', () => {
  const CASES = [
    ['CHAT_TURN_BUSY', { retryable: true }, 'turnBusy', 409],
    ['RATE_LIMITED', { retryAfterSeconds: 17 }, 'rateLimited', 429],
    ['QUOTA_EXCEEDED', {}, 'quotaExceeded', 429],
    ['NoAiConfigAvailableError', {}, 'noServerConfig', 409],
    ['CHAT_NOT_FOUND', {}, 'chatNotFound', 404],
    ['BAD_USER_INPUT', { field: 'userMessage' }, 'messageTooLong', 400],
  ] as const;

  it.each(CASES)('%s → %s', async (serverCode, ext, portalCode, status) => {
    handlers.runChatTurn = () => { throw gqlRefusal(serverCode, ext); };
    const { res, body } = await turnRoute(TURN);
    expect(res.status).toBe(status);
    expect(body.code).toBe(portalCode);
    expect(body.partialTurn).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain('sentinel-server-prose');
    expect(calls.filter((c) => c.op === 'runChatTurn')).toHaveLength(1);
  });

  it('RATE_LIMITED shows the wait, and returns it', async () => {
    handlers.runChatTurn = () => { throw gqlRefusal('RATE_LIMITED', { retryAfterSeconds: 17 }); };
    const { body } = await turnRoute(TURN);
    expect(body.error).toMatch(/17 seconds/);
    expect(body.retryAfterSeconds).toBe(17);
  });

  it('CHAT_TURN_BUSY says it is retryable', async () => {
    handlers.runChatTurn = () => { throw gqlRefusal('CHAT_TURN_BUSY', { retryable: true }); };
    const { body } = await turnRoute(TURN);
    expect(body.retryable).toBe(true);
  });

  it('every message is distinct', async () => {
    const seen = new Set<string>();
    for (const [serverCode, ext] of CASES) {
      handlers.runChatTurn = () => { throw gqlRefusal(serverCode, ext); };
      const { body } = await turnRoute(TURN);
      seen.add(String(body.error));
    }
    expect(seen.size).toBe(CASES.length);
  });
});

describe('turn route: returned FAILED / UNKNOWN (the user message is stored) reload, each with its own copy', () => {
  const CASES = [
    ['FAILED', 'LLM_CALL_FAILED', null, 'turnLlmFailed'],
    ['UNKNOWN', 'LLM_OUTCOME_UNKNOWN', null, 'turnOutcomeUnknown'],
    ['FAILED', 'INVALID_MODEL_RESPONSE', null, 'turnInvalidResponse'],
    ['FAILED', 'QUOTA_EXCEEDED', null, 'turnQuotaExceeded'],
    ['FAILED', 'DEADLINE_EXCEEDED', null, 'turnDeadline'],
    ['UNKNOWN', 'TURN_ABANDONED', null, 'turnAbandoned'],
    ['FAILED', 'AUTHORING_ATTESTATION_MISSING', 'msg-1', 'partialTurnAttestationMissing'],
    ['FAILED', 'AUTHOR_TASK_BROKEN', 'msg-1', 'partialTurnAuthorTaskBroken'],
    ['FAILED', 'EDGE_CONDITION_FAILED', 'msg-1', 'partialTurnEdgeConditionFailed'],
    ['FAILED', 'SOMETHING_NEW', null, 'turnNotApplied'],
    ['RUNNING', null, null, 'turnInFlight'],
  ] as const;

  it.each(CASES)('%s %s → %s, 409 with partialTurn, sent once', async (state, errorCode, messageId, portalCode) => {
    handlers.runChatTurn = () => applied({ state, errorCode, assistantMessageId: messageId, response: null });
    const { res, body } = await turnRoute(TURN);
    expect(res.status).toBe(409);
    expect(body).toMatchObject({ code: portalCode, partialTurn: true });
    expect(JSON.stringify(body)).not.toContain(String(errorCode === 'SOMETHING_NEW' ? errorCode : 'sentinel'));
    // UNKNOWN is never re-sent by the portal, with this key or a new one.
    expect(calls.filter((c) => c.op === 'runChatTurn')).toHaveLength(1);
  });

  it('a refused-reply code with no saved reply does not claim the reply was saved', async () => {
    handlers.runChatTurn = () => applied({ state: 'FAILED', errorCode: 'AUTHOR_TASK_BROKEN', assistantMessageId: null, response: null });
    const { body } = await turnRoute(TURN);
    expect(body.code).toBe('turnNotApplied');
  });

  it('every message is distinct', async () => {
    const seen = new Set<string>();
    for (const [state, errorCode, messageId] of CASES) {
      handlers.runChatTurn = () => applied({ state, errorCode, assistantMessageId: messageId, response: null });
      const { body } = await turnRoute(TURN);
      seen.add(String(body.error));
    }
    expect(seen.size).toBe(CASES.length);
  });
});

describe('start route: no welcome model call (W1)', () => {
  it('starts the chat and makes no turn, no key resolution and no SDK call', async () => {
    handlers.startChat = () => startChat();
    const { POST } = await import('./start/+server');
    const res = await POST({ request: post('start', { agentId: 'a', appId: 'app-1' }), locals: { token: 't' } } as never);
    const body = JSON.parse(await res.text());
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ chatId: 'chat-1', welcomeMessage: null, welcomeError: null, stageName: 'hello' });
    expect(ops()).toEqual(['startChat']);
    expect(sdkCalls).toEqual([]);
  });
});

describe('tester: test-run, persona and fixtures run on the server', () => {
  it('test-run: one runChatTurn with a fresh key, the judge by assistantMessageId, no SDK call', async () => {
    handlers.startChat = () => startChat();
    handlers.runChatTurn = () => applied();
    handlers.judgeChatReply = () => ({ judgeChatReply: { judgeId: 'j1', state: 'APPLIED', replayed: false, evaluated: true, score: 0.9, rationale: 'fine', errorCode: null } });
    const { POST } = await import('./test-run/+server');
    const res = await POST({
      request: post('test-run', { agentId: 'a', appId: 'app-1', message: 'hi', assertion: { mode: 'llm-judge', criterion: 'is polite', threshold: 0.5 } }),
      locals: { token: 't', user: { id: 'u' } },
    } as never);
    const body = JSON.parse(await res.text());
    expect(res.status).toBe(200);
    expect(body.reply).toBe('Hello from the server');
    expect(body.assertion).toMatchObject({ verdict: 'pass', judgeScore: 0.9 });
    const turn = calls.find((c) => c.op === 'runChatTurn')!;
    expect(turn.vars).toMatchObject({ chatId: 'chat-1', userMessage: 'hi' });
    expect(typeof turn.vars.clientKey).toBe('string');
    const judge = calls.find((c) => c.op === 'judgeChatReply')!;
    expect(judge.vars).toMatchObject({ chatId: 'chat-1', messageId: 'msg-1', criterion: 'is polite' });
    expect(judge.vars.clientKey).not.toBe(turn.vars.clientKey);
    for (const op of DECRYPTING) expect(ops()).not.toContain(op);
    expect(calls.filter((c) => c.op === 'runChatTurn')).toHaveLength(1);
    expect(sdkCalls).toEqual([]);
  });

  it('test-run: a judge with evaluated:false is unevaluated, never a fail', async () => {
    handlers.startChat = () => startChat();
    handlers.runChatTurn = () => applied();
    handlers.judgeChatReply = () => ({ judgeChatReply: { judgeId: 'j1', state: 'APPLIED', replayed: false, evaluated: false, score: null, rationale: null, errorCode: null } });
    const { POST } = await import('./test-run/+server');
    const res = await POST({
      request: post('test-run', { agentId: 'a', appId: 'app-1', message: 'hi', assertion: { mode: 'llm-judge', criterion: 'c', threshold: 0.5 } }),
      locals: { token: 't', user: { id: 'u' } },
    } as never);
    const body = JSON.parse(await res.text());
    expect(body.assertion.verdict).toBe('unevaluated');
  });

  it.each([
    ['CHAT_NOT_FOUND', {}],
    ['RATE_LIMITED', { retryAfterSeconds: 9 }],
    ['QUOTA_EXCEEDED', {}],
    ['NoAiConfigAvailableError', {}],
    ['BAD_USER_INPUT', { field: 'criterion' }],
  ])('test-run: a judge refused %s is unevaluated with its own detail', async (code, ext) => {
    handlers.startChat = () => startChat();
    handlers.runChatTurn = () => applied();
    handlers.judgeChatReply = () => { throw gqlRefusal(code, ext); };
    const { POST } = await import('./test-run/+server');
    const res = await POST({
      request: post('test-run', { agentId: 'a', appId: 'app-1', message: 'hi', assertion: { mode: 'llm-judge', criterion: 'c', threshold: 0.5 } }),
      locals: { token: 't', user: { id: 'u' } },
    } as never);
    const body = JSON.parse(await res.text());
    expect(body.assertion.verdict).toBe('unevaluated');
    expect(body.assertion.detail).not.toContain('sentinel-server-prose');
  });

  it('test-run: a refused turn answers with the refusal\'s own copy', async () => {
    handlers.startChat = () => startChat();
    handlers.runChatTurn = () => { throw gqlRefusal('NoAiConfigAvailableError'); };
    const { POST } = await import('./test-run/+server');
    const res = await POST({ request: post('test-run', { agentId: 'a', appId: 'app-1', message: 'hi' }), locals: { token: 't', user: { id: 'u' } } } as never);
    const body = JSON.parse(await res.text());
    expect(res.status).toBe(409);
    expect(body.code).toBe('noServerConfig');
  });

  it('test-persona: one runChatTurn per scripted message, each with its own key, no SDK call', async () => {
    handlers.startChat = () => startChat();
    handlers.runChatTurn = () => applied();
    const { POST } = await import('./test-persona/+server');
    const res = await POST({
      request: post('test-persona', { agentId: 'a', appId: 'app-1', personaName: 'P', openingMessage: 'one', followUpMessages: ['two', 'three'] }),
      locals: { token: 't', user: { id: 'u' } },
    } as never);
    expect(res.status).toBe(200);
    const turns = calls.filter((c) => c.op === 'runChatTurn');
    expect(turns.map((c) => c.vars.userMessage)).toEqual(['one', 'two', 'three']);
    expect(new Set(turns.map((c) => c.vars.clientKey)).size).toBe(3);
    for (const op of DECRYPTING) expect(ops()).not.toContain(op);
    expect(sdkCalls).toEqual([]);
  });
});
