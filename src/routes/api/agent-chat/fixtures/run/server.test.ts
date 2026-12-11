/**
 * Spec 019 T025 — /api/agent-chat/fixtures/run endpoint tests.
 *
 * Covers: single-fixture replay, run-all, drift computation, cost-cap
 * branch, and "no baseline yet" handling.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ORG_LISTED_AGENTS_QUERY,
  TESTER_AGENT_QUERY,
  MY_AGENTS_QUERY,
  FIXTURE_NODES_QUERY,
  START_CHAT_MUTATION,
  UPDATE_NODE_MUTATION,
} from '$lib/server/queries';
import { __resetRateLimit } from '$lib/server/rate-limit';
import { asTesterManager } from '$lib/test/tester-manage';

const mockRequest = vi.fn();
const mockRunChatTurn = vi.fn();
const mockJudgeAgentReply = vi.fn();

vi.mock('$lib/server/api', () => ({
  gqlClient: () => ({ request: (q: string, v?: unknown) => asTesterManager(mockRequest)(q, v) }),
}));

vi.mock('$lib/server/llm/agentChatTurn.js', () => ({
  runChatTurn: (...args: unknown[]) => mockRunChatTurn(...args),
  fetchAgentAIConfig: vi.fn().mockResolvedValue({
    provider: 'anthropic', apiKey: 'sk-test', model: 'claude-sonnet-4-6',
  }),
}));

// portal#1611: one config resolution per fixture chat, before startChat. The
// real resolution is pinned in ../llm-model-1611.test.ts; here it is fixed so the
// fixture runner's WIRING (start variables, reuse across both turns) is what is tested.
const mockResolveChatAi = vi.fn();
vi.mock('$lib/server/llm/chatAi.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('$lib/server/llm/chatAi.js')>()),
  resolveChatAi: (...args: unknown[]) => mockResolveChatAi(...args),
}));

vi.mock('$lib/server/agent-tester/llm-judge', async () => {
  const actual = await vi.importActual<typeof import('$lib/server/agent-tester/llm-judge')>(
    '$lib/server/agent-tester/llm-judge',
  );
  return {
    ...actual,
    judgeAgentReply: (...args: unknown[]) => mockJudgeAgentReply(...args),
  };
});

beforeEach(() => {
  mockRequest.mockReset();
  mockRunChatTurn.mockReset();
  mockResolveChatAi.mockReset();
  mockResolveChatAi.mockResolvedValue({ ok: true, ai: { provider: 'anthropic', apiKey: 'sk-test', model: 'model-X' } });
  mockJudgeAgentReply.mockReset();
  // #441's limiter is a process-local Map keyed on the caller's token, and
  // every case here uses the same one — so its budget (10/min) was being spent
  // ACROSS tests, not within them. It went unnoticed while the file had fewer
  // cases than the budget; adding four tipped it, and the failure surfaced on
  // the last two tests in the file rather than on the ones that caused it.
  __resetRateLimit();
});

async function importPOST() {
  const mod = await import('./+server');
  return mod.POST;
}

function ev(opts: { body: unknown; token?: string | null }) {
  return {
    request: new Request('http://test/api/agent-chat/fixtures/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appId: 'app-1', ...(opts.body as object) }),
    }),
    locals: { token: opts.token === undefined ? 'test-token' : opts.token, user: { id: 'u1' } },
  } as Parameters<Awaited<ReturnType<typeof importPOST>>>[0];
}

function fixtureNode(loc: string, opts: { assertionMode?: 'literal-contains' | 'llm-judge'; captureReply?: string | null; captureVerdict?: 'pass' | 'fail' | null } = {}) {
  return {
    id: loc.replace('fixtures:', 'node-'),
    loc,
    memoryId: 'sys-mem-a',
    data: {
      version: 1,
      label: 'lbl',
      turns: [{
        user: 'hello',
        persona: null,
        assertion: opts.assertionMode === 'literal-contains'
          ? { mode: 'literal-contains', value: 'Welcome' } // matches default reply "Hi! Welcome."
          : opts.assertionMode === 'llm-judge'
            ? { mode: 'llm-judge', criterion: 'be welcoming', threshold: 0.7 }
            : null,
        capturedReply: opts.captureReply === undefined ? 'Hi! Welcome.' : opts.captureReply,
        capturedRoute: opts.captureReply === null ? null : { conversationLoc: 'c', stageLoc: 's', personaName: null },
        capturedVerdict: opts.captureVerdict === undefined ? 'pass' : opts.captureVerdict,
        capturedAt: opts.captureReply === null ? null : '2026-05-13T00:00:00.000Z',
      }],
      createdAt: '2026-05-13T00:00:00.000Z',
      updatedAt: '2026-05-13T00:00:00.000Z',
    },
  };
}

// Mock the chat-platform end-to-end and provide configurable nodes.
function setupChat(opts: {
  nodes: ReturnType<typeof fixtureNode>[];
  replyText?: string;
  agentScope?: 'org' | 'personal';
}) {
  mockRequest.mockImplementation(async (query: string, vars?: unknown) => {
    if (query === TESTER_AGENT_QUERY) {
      const ref = (vars as { ref?: string } | undefined)?.ref;
      if ((opts.agentScope ?? 'org') === 'org') return { agent: ref === 'agent-aaa' ? { id: 'agent-aaa', name: 'A', urn: 'hrn:agent:a', organizationId: 'org-a', systemMemoryId: 'sys-mem-a' } : null };
      return { agent: ref === 'agent-personal' ? { id: 'agent-personal', name: 'P', urn: 'hrn:agent:p', organizationId: null, systemMemoryId: 'sys-mem-a' } : null };
    }
    if (query === ORG_LISTED_AGENTS_QUERY) {
      return { organization: { id: 'org-a', name: 'A', agents: [{ id: 'agent-aaa', organizationId: 'org-a', systemMemoryId: 'sys-mem-a' }] } };
    }
    if (query === MY_AGENTS_QUERY) {
      const items = opts.agentScope === 'personal'
        ? [{ id: 'agent-personal', organizationId: null, systemMemoryId: 'sys-mem-a' }]
        : [];
      return { agents: { items, total: items.length } };
    }
    if (query === FIXTURE_NODES_QUERY) return { findNodes: { hits: (vars as { offset?: number } | undefined)?.offset ? [] : opts.nodes.map((node) => ({ node })) } };
    if (query === START_CHAT_MUTATION) {
      return { startChat: {
        chatId: 'c1', systemMessage: 'sys', tools: null,
        conversationName: 'c', stageName: 's',
      } };
    }
    if (query === UPDATE_NODE_MUTATION) return { updateNode: { id: 'n', loc: 'fixtures:abc' } };
    throw new Error(`Unexpected query: ${query.slice(0, 40)}`);
  });
  // Welcome + user turn.
  mockRunChatTurn
    .mockResolvedValueOnce({
      assistantMessage: 'welcome turn discarded',
      stageTransitioned: false, newStageName: null, conversationHandoff: null,
      chatEnded: false, onTrack: true, offTrackReason: null,
    })
    .mockResolvedValueOnce({
      assistantMessage: opts.replyText ?? 'Hi! Welcome.',
      stageTransitioned: false, newStageName: null, conversationHandoff: null,
      chatEnded: false, onTrack: true, offTrackReason: null,
    });
}

describe('POST /api/agent-chat/fixtures/run', () => {
  it('portal#1611 A5: startChat carries the model; both turns reuse the one resolution made before it', async () => {
    setupChat({ nodes: [fixtureNode('fixtures:abc')] });
    const POST = await importPOST();
    const res = await POST(ev({ body: { agentId: 'agent-aaa', fixtureLoc: 'fixtures:abc' } }));
    expect(res.status).toBe(200);
    expect(mockResolveChatAi).toHaveBeenCalledTimes(1);
    const startVars = mockRequest.mock.calls.find((c) => c[0] === START_CHAT_MUTATION)![1];
    expect(startVars).toEqual({ agentRef: 'agent-aaa', appRef: 'app-1', conversationName: null, scope: 'private', isTestRun: true, llmModel: 'model-X' });
    const resolution = await mockResolveChatAi.mock.results[0].value;
    expect(mockRunChatTurn).toHaveBeenCalledTimes(2);
    expect(mockRunChatTurn.mock.calls.map((c) => c[0].ai)).toEqual([resolution, resolution]);
  });

  it('portal#1611 A4: with no resolved config the chat still starts and the key is omitted', async () => {
    mockResolveChatAi.mockResolvedValue({ ok: false, error: new Error('none') });
    setupChat({ nodes: [fixtureNode('fixtures:abc')] });
    const POST = await importPOST();
    await POST(ev({ body: { agentId: 'agent-aaa', fixtureLoc: 'fixtures:abc' } }));
    const startVars = mockRequest.mock.calls.find((c) => c[0] === START_CHAT_MUTATION)![1];
    expect('llmModel' in startVars).toBe(false);
  });

  it('portal#2683: a CHAT_APP_NOT_IDENTIFIED refusal is that fixture\'s fixed message, never server text', async () => {
    setupChat({ nodes: [fixtureNode('fixtures:abc')] });
    const base = mockRequest.getMockImplementation()!;
    const prose = 'raw server prose that must not reach the user';
    mockRequest.mockImplementation(async (query: string, vars: unknown) => {
      if (query === START_CHAT_MUTATION) {
        throw Object.assign(new Error(prose), { response: { errors: [{ message: prose, extensions: { code: 'CHAT_APP_NOT_IDENTIFIED' } }] } });
      }
      return base(query, vars);
    });
    const POST = await importPOST();
    const res = await POST(ev({ body: { agentId: 'agent-aaa', fixtureLoc: 'fixtures:abc' } }));
    const body = await res.json();
    expect(body.results[0].error).toBe("This chat can't start because it isn't tied to an App. Open it from an App that installs this Agent and try again.");
    expect(JSON.stringify(body)).not.toContain(prose);
  });

  it('keeps provider text out of per-fixture failures', async () => {
    setupChat({ nodes: [fixtureNode('fixtures:abc')] });
    mockRunChatTurn.mockReset().mockRejectedValueOnce(new Error('Authorization: Bearer sk-synthetic-966'));
    const POST = await importPOST();
    const res = await POST(ev({ body: { agentId: 'agent-aaa', fixtureLoc: 'fixtures:abc' } }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.results[0].error).toBe('Chat request failed. Please try again.');
    expect(JSON.stringify(body)).not.toContain('sk-synthetic-966');
  });
  it('does not trust a provider error that repeats the ended-welcome reason', async () => {
    setupChat({ nodes: [fixtureNode('fixtures:abc')] });
    mockRunChatTurn.mockReset().mockRejectedValueOnce(
      new Error('Chat ended during the welcome turn before the fixture message was sent.'),
    );
    const POST = await importPOST();
    const res = await POST(ev({ body: { agentId: 'agent-aaa', fixtureLoc: 'fixtures:abc' } }));
    const body = await res.json();
    expect(body.results[0].error).toBe('Chat request failed. Please try again.');
  });
  it('replays a fixture for the caller\'s personal agent', async () => {
    setupChat({ nodes: [fixtureNode('fixtures:abc')], agentScope: 'personal' });
    const POST = await importPOST();
    const res = await POST(ev({ body: { agentId: 'agent-personal', fixtureLoc: 'fixtures:abc' } }));
    expect(res.status).toBe(200);
    expect((await res.json()).summary.totalRuns).toBe(1);
    expect(mockRequest).toHaveBeenCalledWith(FIXTURE_NODES_QUERY, { limit: 500, offset: 0, memoryIds: ['sys-mem-a'] });
    expect(mockRequest).toHaveBeenCalledWith(START_CHAT_MUTATION, expect.objectContaining({ agentRef: 'agent-personal' }));
  });

  it('does not send a fixture message or accept a baseline after an ended welcome', async () => {
    setupChat({ nodes: [fixtureNode('fixtures:abc', { assertionMode: 'literal-contains' })] });
    mockRunChatTurn.mockReset().mockResolvedValueOnce({
      assistantMessage: 'Goodbye.',
      stageTransitioned: false, newStageName: null, conversationHandoff: null,
      chatEnded: true, onTrack: true, offTrackReason: null,
    });
    const POST = await importPOST();
    const res = await POST(ev({ body: {
      agentId: 'agent-aaa', fixtureLoc: 'fixtures:abc', acceptNewBaseline: true,
    } }));
    const report = await res.json();

    expect(res.status).toBe(200);
    expect(mockRunChatTurn).toHaveBeenCalledTimes(1);
    expect(mockRunChatTurn.mock.calls[0][0].userMessage).toBeNull();
    expect(report.results[0]).toEqual({
      fixtureLoc: 'fixtures:abc',
      error: 'Chat ended during the welcome turn before the fixture message was sent.',
    });
    expect(report.summary).toMatchObject({ passed: 0, failed: 0, errored: 1 });
    expect(mockJudgeAgentReply).not.toHaveBeenCalled();
    expect(mockRequest.mock.calls.some((c) => c[0] === UPDATE_NODE_MUTATION)).toBe(false);
  });

  it('single fixture replay: reports still-passing when reply matches baseline', async () => {
    setupChat({ nodes: [fixtureNode('fixtures:abc', { assertionMode: 'literal-contains' })] });
    const POST = await importPOST();
    const res = await POST(ev({ body: { agentId: 'agent-aaa', fixtureLoc: 'fixtures:abc' } }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.summary.totalRuns).toBe(1);
    expect(body.summary.passed).toBe(1);
    expect(body.results[0].drift.verdict).toBe('still-passing');
    expect(body.results[0].drift.reply).toBe('same');
  });

  it('single fixture replay: reports newly-failing when reply changed AND assertion now fails', async () => {
    setupChat({
      nodes: [fixtureNode('fixtures:abc', { assertionMode: 'literal-contains' })],
      replyText: 'Yes?', // does NOT contain "welcome"
    });
    const POST = await importPOST();
    const res = await POST(ev({ body: { agentId: 'agent-aaa', fixtureLoc: 'fixtures:abc' } }));
    const body = await res.json();
    expect(body.results[0].newVerdict).toBe('fail');
    expect(body.results[0].drift.verdict).toBe('newly-failing');
    expect(body.results[0].drift.reply).toBe('different');
  });

  // ─── #808: a replay that produced no verdict is not a regression ──────────

  it('an unevaluated replay reports drift "unevaluated", NOT "newly-failing"', async () => {
    // The defect this pins is the drift fallback, not the verdict alone. The
    // old trailing `else verdictDrift = 'newly-failing'` was written for "the
    // new verdict is fail" and inherited "unevaluated" the moment the union
    // grew — so an unreachable judge would have been reported to the user as a
    // fixture that started failing, on a green baseline, with nothing about the
    // agent having changed.
    setupChat({ nodes: [fixtureNode('fixtures:abc', { assertionMode: 'llm-judge' })] });
    mockJudgeAgentReply.mockResolvedValueOnce({ score: null, rationale: 'judge unreachable (timeout)' });
    const POST = await importPOST();
    const res = await POST(ev({ body: { agentId: 'agent-aaa', fixtureLoc: 'fixtures:abc' } }));
    const body = await res.json();
    expect(body.results[0].newVerdict).toBe('unevaluated');
    expect(body.results[0].drift.verdict).toBe('unevaluated');
    expect(body.results[0].drift.verdict).not.toBe('newly-failing');
    // Reply and route drift ARE still computed — the chat turn ran fine, and
    // only the assertion did not. Losing them would trade one silence for another.
    expect(body.results[0].drift.reply).toBe('same');
    expect(body.results[0].drift.route).toBe('same');
  });

  it('summary counts an unevaluated run apart from failures', async () => {
    setupChat({ nodes: [fixtureNode('fixtures:abc', { assertionMode: 'llm-judge' })] });
    mockJudgeAgentReply.mockResolvedValueOnce({ score: null, rationale: 'judge unreachable' });
    const POST = await importPOST();
    const res = await POST(ev({ body: { agentId: 'agent-aaa', fixtureLoc: 'fixtures:abc' } }));
    const body = await res.json();
    expect(body.summary.unevaluated).toBe(1);
    // "1 failed" on this run would say the agent regressed on a fixture it was
    // never measured against.
    expect(body.summary.failed).toBe(0);
    expect(body.summary.passed).toBe(0);
    expect(body.summary.errored).toBe(0);
  });

  it('acceptNewBaseline refuses an unevaluated run, and says so', async () => {
    setupChat({ nodes: [fixtureNode('fixtures:abc', { assertionMode: 'llm-judge' })] });
    mockJudgeAgentReply.mockResolvedValueOnce({ score: null, rationale: 'judge unreachable' });
    const POST = await importPOST();
    const res = await POST(ev({ body: {
      agentId: 'agent-aaa', fixtureLoc: 'fixtures:abc', acceptNewBaseline: true,
    } }));
    const body = await res.json();
    // The write must not happen: baselining a non-result would freeze a
    // transient judge outage into the fixture as its expected behaviour.
    expect(mockRequest.mock.calls.some((c) => c[0] === UPDATE_NODE_MUTATION)).toBe(false);
    // And it must not happen SILENTLY — the caller asked for a write.
    expect(body.results[0].baselineRefused).toMatch(/no verdict/);
  });

  it('acceptNewBaseline still writes when the run DID produce a verdict', async () => {
    // The other direction: the refusal must be scoped to unevaluated runs, or
    // it quietly breaks the feature it is guarding.
    setupChat({ nodes: [fixtureNode('fixtures:abc', { assertionMode: 'literal-contains' })] });
    const POST = await importPOST();
    const res = await POST(ev({ body: {
      agentId: 'agent-aaa', fixtureLoc: 'fixtures:abc', acceptNewBaseline: true,
    } }));
    const body = await res.json();
    expect(mockRequest.mock.calls.some((c) => c[0] === UPDATE_NODE_MUTATION)).toBe(true);
    expect(body.results[0].baselineRefused).toBeUndefined();
  });

  // @codex P2 on #812. `computeDrift` returns `no-baseline` before it looks at
  // the verdict at all, so these two facts are simultaneously true and the
  // drift field can carry only one of them. That is fine for drift — with no
  // baseline there is genuinely nothing to compare — but it means `newVerdict`
  // is the ONLY field that answers "did this run produce a verdict", and
  // anything gating on that question has to read it. The UI was reading drift,
  // and offered "Accept new baseline" on exactly this fixture.
  it('an unevaluated run with no baseline: drift says no-baseline, newVerdict still says unevaluated', async () => {
    setupChat({
      nodes: [fixtureNode('fixtures:abc', {
        assertionMode: 'llm-judge',
        captureReply: null, captureVerdict: null,
      })],
    });
    mockJudgeAgentReply.mockResolvedValueOnce({ score: null, rationale: 'judge unreachable' });
    const POST = await importPOST();
    const res = await POST(ev({ body: { agentId: 'agent-aaa', fixtureLoc: 'fixtures:abc' } }));
    const body = await res.json();
    expect(body.results[0].drift.verdict).toBe('no-baseline');
    expect(body.results[0].newVerdict).toBe('unevaluated');
    expect(body.summary.unevaluated).toBe(1);
  });

  it('and the baseline write is still refused in that case', async () => {
    // The endpoint was already correct here — it gates on the verdict. Pinned
    // so the server side cannot regress into agreeing with the old UI gate.
    setupChat({
      nodes: [fixtureNode('fixtures:abc', {
        assertionMode: 'llm-judge',
        captureReply: null, captureVerdict: null,
      })],
    });
    mockJudgeAgentReply.mockResolvedValueOnce({ score: null, rationale: 'judge unreachable' });
    const POST = await importPOST();
    const res = await POST(ev({ body: {
      agentId: 'agent-aaa', fixtureLoc: 'fixtures:abc', acceptNewBaseline: true,
    } }));
    const body = await res.json();
    expect(mockRequest.mock.calls.some((c) => c[0] === UPDATE_NODE_MUTATION)).toBe(false);
    expect(body.results[0].baselineRefused).toMatch(/no verdict/);
  });

  it('no-baseline fixture: drift.verdict = "no-baseline"', async () => {
    setupChat({
      nodes: [fixtureNode('fixtures:abc', {
        assertionMode: 'literal-contains',
        captureReply: null, captureVerdict: null,
      })],
    });
    const POST = await importPOST();
    const res = await POST(ev({ body: { agentId: 'agent-aaa', fixtureLoc: 'fixtures:abc' } }));
    const body = await res.json();
    expect(body.results[0].drift.verdict).toBe('no-baseline');
  });

  it('run-all: iterates every fixture in the agent\'s system memory', async () => {
    setupChat({ nodes: [
      fixtureNode('fixtures:abc', { assertionMode: 'literal-contains' }),
      fixtureNode('fixtures:def', { assertionMode: 'literal-contains' }),
    ] });
    // setupChat mocked 2 runChatTurn calls; for 2 fixtures we need 4.
    mockRunChatTurn
      .mockResolvedValueOnce({ assistantMessage: 'welcome 2', stageTransitioned: false, newStageName: null, conversationHandoff: null, chatEnded: false, onTrack: true, offTrackReason: null })
      .mockResolvedValueOnce({ assistantMessage: 'Hi! Welcome.', stageTransitioned: false, newStageName: null, conversationHandoff: null, chatEnded: false, onTrack: true, offTrackReason: null });
    const POST = await importPOST();
    const res = await POST(ev({ body: { agentId: 'agent-aaa' } })); // no fixtureLoc → all
    const body = await res.json();
    expect(body.summary.totalRuns).toBe(2);
  });

  it('cost-cap exceeded: returns 409 with the estimate when batch cost exceeds the cap', async () => {
    // 25 fixtures × 2 agent-turns × $0.01 = $0.50 agent cost,
    // + 25 llm-judge × $0.005 = $0.125 judge cost
    // = $0.625 total > $0.10 default cap.
    const nodes = Array.from({ length: 25 }, (_, i) =>
      fixtureNode(`fixtures:${i.toString().padStart(3, '0')}`, { assertionMode: 'llm-judge' }),
    );
    setupChat({ nodes });
    const POST = await importPOST();
    const res = await POST(ev({ body: { agentId: 'agent-aaa' } }));
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toBe('cost-cap-exceeded');
    expect(body.estimatedCost.amount).toBeGreaterThan(0.10);
  });

  it('cost-cap acknowledged: proceeds past the cap', async () => {
    // Same 25-fixture setup, but acknowledged.
    const nodes = Array.from({ length: 25 }, (_, i) =>
      fixtureNode(`fixtures:${i.toString().padStart(3, '0')}`, { assertionMode: 'llm-judge' }),
    );
    setupChat({ nodes });
    // Mock 25 turn pairs.
    for (let i = 0; i < 25; i++) {
      mockRunChatTurn.mockResolvedValueOnce({ assistantMessage: 'welcome', stageTransitioned: false, newStageName: null, conversationHandoff: null, chatEnded: false, onTrack: true, offTrackReason: null });
      mockRunChatTurn.mockResolvedValueOnce({ assistantMessage: 'reply', stageTransitioned: false, newStageName: null, conversationHandoff: null, chatEnded: false, onTrack: true, offTrackReason: null });
      mockJudgeAgentReply.mockResolvedValueOnce({ score: 0.9, rationale: 'good' });
    }
    const POST = await importPOST();
    const res = await POST(ev({ body: { agentId: 'agent-aaa', costCapAcknowledged: true } }));
    expect(res.status).toBe(200);
  });

  it('404 when the agent is outside both caller scopes', async () => {
    mockRequest.mockImplementation(async (query: string, vars?: unknown) => {
      if (query === TESTER_AGENT_QUERY) return { agent: null };
      if (query === MY_AGENTS_QUERY) return { agents: { items: [], total: 0 } };
      throw new Error('unexpected');
    });
    const POST = await importPOST();
    const res = await POST(ev({ body: { agentId: 'agent-other' } }));
    expect(res.status).toBe(404);
  });

  it('404 when fixtureLoc points at a non-existent fixture', async () => {
    setupChat({ nodes: [] });
    const POST = await importPOST();
    const res = await POST(ev({ body: { agentId: 'agent-aaa', fixtureLoc: 'fixtures:nope' } }));
    expect(res.status).toBe(404);
  });
});
