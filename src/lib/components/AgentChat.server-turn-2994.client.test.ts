import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ComponentProps } from 'svelte';
import { startNewChat } from '$lib/test/startNewChat';
import { mountComponent, tick, wait, type Mounted } from '$lib/test/mountComponent';
import AgentChat from './AgentChat.svelte';
import type { ChatAiChoiceOption } from '$lib/chat-ai-choice';

/**
 * portal#2994: the chat page's side of the server-owned turn (hadron-server#1418).
 *
 *  - Every send carries its own `clientKey`; a lost answer is sent again ONCE with the SAME key (the server returns the
 *    stored turn, no second model call), and a new send is a new key.
 *  - Twice without an answer, the turn may have run: the chat reloads, and the text is NOT put back in the input.
 *  - A saved turn (409 + partialTurn) reloads with the route's copy and leaves the input empty (portal#916's path).
 *  - C1: the turn takes no config choice, so the AI config picker is fixed once a chat has started.
 */
const CHOICES: ChatAiChoiceOption[] = [
  { value: 'default', name: 'default', provider: null, model: null, isDefault: true, isAppChatbotConfig: false, unavailableReason: null },
  { value: 'cfg-fast', name: 'fast', provider: 'anthropic', model: 'haiku', isDefault: false, isAppChatbotConfig: true, unavailableReason: null },
];

let resumeGate: Promise<void> | null = null;
type Turn = (body: Record<string, unknown>) => Response | Promise<Response>;
const bodies: Array<{ url: string; body: Record<string, unknown> }> = [];
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
function stub(turn: Turn) {
  bodies.length = 0;
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input).replace(/\?.*/, '');
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    bodies.push({ url, body });
    if (url.includes('/api/agent-chat/list')) return json({ chats: [] });
    if (url.includes('/api/agent-chat/start')) {
      return json({ chatId: 'chats:c1', conversationName: 'c', stageName: 's', welcomeMessage: null, welcomeError: null, scope: 'private' });
    }
    if (url.includes('/api/agent-chat/resume')) {
      if (resumeGate) await resumeGate;
      return json({ chat: { title: 'c', conversationName: 'c', stageName: 's', scope: 'private', aiConfigChoice: null }, messages: [{ role: 'user', content: 'hello there', seq: 1, createdAt: '2026-12-07T00:00:00Z' }], hasOlder: false });
    }
    if (url.includes('/api/agent-chat/turn')) return turn(body);
    return json({});
  }));
}
const turns = () => bodies.filter((b) => b.url === '/api/agent-chat/turn').map((b) => b.body);
const box = () => document.querySelector('textarea') as HTMLTextAreaElement;
const text = () => document.body.textContent ?? '';

async function until(ready: () => boolean, what: string, ms = 2000): Promise<void> {
  const deadline = Date.now() + ms;
  while (!ready()) {
    if (Date.now() > deadline) throw new Error(`timed out after ${ms}ms waiting for ${what}`);
    await wait(5);
  }
  await tick();
}
async function send(message: string) {
  box().value = message;
  box().dispatchEvent(new Event('input', { bubbles: true }));
  await tick();
  [...document.querySelectorAll('button')].find((b) => /send/i.test(`${b.getAttribute('aria-label') ?? ''} ${b.textContent ?? ''}`))!.click();
}
const live = new Set<Mounted<Record<string, unknown>>>();
async function openNewChat(props: Partial<ComponentProps<typeof AgentChat>> = {}) {
  const m = mountComponent(AgentChat, { agentId: 'a1', appId: 'app-1', ...props }) as unknown as Mounted<Record<string, unknown>>;
  live.add(m);
  await until(() => bodies.some((b) => b.url === '/api/agent-chat/list'), 'the chat list');
  startNewChat();
  await until(() => box()?.disabled === false, 'the new chat to become active');
  return m;
}
afterEach(() => {
  for (const m of live) {
    try { m.unmount(); } catch { /* already unmounted */ }
  }
  live.clear();
  resumeGate = null;
  vi.unstubAllGlobals();
});

describe('AgentChat: the server-owned turn (#2994)', () => {
  it('each send carries its own clientKey', async () => {
    stub(() => json({ assistantMessage: 'ok' }));
    await openNewChat();
    await send('one');
    await until(() => turns().length === 1 && text().includes('ok'), 'the first reply');
    await send('two');
    await until(() => turns().length === 2, 'the second send');
    const [a, b] = turns();
    expect(typeof a.clientKey).toBe('string');
    expect((a.clientKey as string).length).toBeGreaterThan(0);
    expect(a.clientKey).not.toBe(b.clientKey);
  });

  it('a lost answer is sent again once with the same key, and the stored reply is shown', async () => {
    let n = 0;
    stub(() => {
      n++;
      if (n === 1) throw new TypeError('Failed to fetch');
      return json({ assistantMessage: 'stored reply', replayed: true });
    });
    await openNewChat();
    await send('hello there');
    await until(() => text().includes('stored reply'), 'the replayed reply');
    expect(turns()).toHaveLength(2);
    expect(turns()[1].clientKey).toBe(turns()[0].clientKey);
  });

  it('twice without an answer: the chat reloads and the text is not put back in the input', async () => {
    stub(() => { throw new TypeError('Failed to fetch'); });
    await openNewChat();
    await send('hello there');
    await until(() => bodies.some((b) => b.url === '/api/agent-chat/resume'), 'the reload');
    expect(turns()).toHaveLength(2);
    expect(box().value).toBe('');
    expect(text()).toMatch(/couldn't confirm your message was sent/);
  });

  // Review on #2994: an answer that doesn't prove what the server did is a lost answer, not a refusal.
  it('a proxy page (non-JSON 504) is a lost answer: the same key once more, and the stored reply shows', async () => {
    let n = 0;
    stub(() => (++n === 1 ? new Response('<html>Gateway Timeout</html>', { status: 504 }) : json({ assistantMessage: 'stored reply', replayed: true })));
    await openNewChat();
    await send('hello there');
    await until(() => text().includes('stored reply'), 'the replayed reply');
    expect(turns()).toHaveLength(2);
    expect(turns()[1].clientKey).toBe(turns()[0].clientKey);
  });

  it('a 5xx twice reloads and never refills: the turn may have run', async () => {
    stub(() => json({ error: 'Chat request failed. Please try again.', code: 'failed' }, 500));
    await openNewChat();
    await send('hello there');
    await until(() => bodies.some((b) => b.url === '/api/agent-chat/resume'), 'the reload');
    expect(turns()).toHaveLength(2);
    expect(box().value).toBe('');
  });

  it('busy on the same-key retry is this send\'s own turn still running: reload, never refill', async () => {
    let n = 0;
    stub(() => {
      if (++n === 1) throw new TypeError('Failed to fetch');
      return json({ error: 'Another reply in this chat is still being written. Wait for it to finish, then send again.', code: 'turnBusy', retryable: true }, 409);
    });
    await openNewChat();
    await send('hello there');
    await until(() => bodies.some((b) => b.url === '/api/agent-chat/resume'), 'the reload');
    expect(box().value).toBe('');
  });

  // Blind review on #3052 (B1): a refusal of the retry says nothing about the first attempt, which may have run.
  it.each([
    ['a rate limit (429)', 429, { error: 'Too many messages. Wait 17 seconds, then send again.', code: 'rateLimited', retryAfterSeconds: 17 }],
    ['a lapsed session (401)', 401, { error: 'Unauthorized' }],
  ])('a lost answer then %s on the same-key retry: reload, never refill', async (_label, status, refusal) => {
    let n = 0;
    stub(() => {
      if (++n === 1) throw new TypeError('Failed to fetch');
      return json(refusal, status as number);
    });
    await openNewChat();
    await send('hello there');
    await until(() => bodies.some((b) => b.url === '/api/agent-chat/resume'), 'the reload');
    expect(turns()).toHaveLength(2);
    expect(box().value).toBe('');
    expect(text()).toMatch(/couldn't confirm your message was sent/);
  });

  // Blind review on #3052 (B2): valid JSON in the wrong shape proves nothing, either way.
  it('a 200 without a reply ({}) is a lost answer: the same key once more, and the stored reply shows', async () => {
    let n = 0;
    stub(() => (++n === 1 ? json({}) : json({ assistantMessage: 'stored reply', replayed: true })));
    await openNewChat();
    await send('hello there');
    await until(() => text().includes('stored reply'), 'the replayed reply');
    expect(turns()).toHaveLength(2);
    expect(turns()[1].clientKey).toBe(turns()[0].clientKey);
  });

  it.each([
    ['a 200 of {}', () => json({})],
    ['a 200 array', () => json([{ assistantMessage: 'x' }])],
    ['a 4xx of {}', () => json({}, 409)],
    ['a 4xx array', () => json([], 400)],
  ])('%s twice: reload, never an empty bubble and never a refill', async (_label, answer) => {
    stub(answer);
    await openNewChat();
    await send('hello there');
    await until(() => bodies.some((b) => b.url === '/api/agent-chat/resume'), 'the reload');
    expect(turns()).toHaveLength(2);
    expect(box().value).toBe('');
    expect(text()).toMatch(/couldn't confirm your message was sent/);
  });

  it('the composer stays busy until the reload is done, so a new send cannot be overwritten by it', async () => {
    let release!: () => void;
    resumeGate = new Promise((r) => { release = r; });
    stub(() => { throw new TypeError('Failed to fetch'); });
    await openNewChat();
    await send('hello there');
    await until(() => bodies.some((b) => b.url === '/api/agent-chat/resume'), 'the reload to start');
    await tick();
    expect(box().disabled).toBe(true);
    release();
    await until(() => text().includes("couldn't confirm"), 'the notice');
    expect(box().disabled).toBe(false);
  });

  it('a saved turn reloads with the route\'s copy and leaves the input empty', async () => {
    stub(() => json({ error: 'Your message was saved, but the AI provider refused the call, so there is no reply. Send another message to try again.', code: 'turnLlmFailed', partialTurn: true }, 409));
    await openNewChat();
    await send('hello there');
    await until(() => bodies.some((b) => b.url === '/api/agent-chat/resume'), 'the reload');
    await until(() => text().includes('AI provider refused the call'), 'the notice');
    expect(turns()).toHaveLength(1);
    expect(box().value).toBe('');
  });

  it('a definitive 409 on the first attempt (nothing written) rolls back and refills, as before', async () => {
    stub(() => json({ error: 'Another reply in this chat is still being written. Wait for it to finish, then send again.', code: 'turnBusy', retryable: true }, 409));
    await openNewChat();
    await send('hello there');
    await until(() => text().includes('still being written'), 'the refusal');
    expect(box().value).toBe('hello there');
    expect(bodies.some((b) => b.url === '/api/agent-chat/resume')).toBe(false);
  });

  it('C1: once a chat has started, the AI config picker is fixed and says why; the turn sends no choice', async () => {
    stub(() => json({ assistantMessage: 'ok' }));
    await openNewChat({ aiChoices: CHOICES });
    const select = document.querySelector('select#agent-chat-ai-config') as HTMLSelectElement;
    expect(select.disabled).toBe(true);
    expect(document.querySelector('[data-testid="ai-config-help"]')!.textContent).toMatch(/Set for this chat/);
    // UX review on #3052: the reader hears the reason and the way out, not only the short line.
    const described = document.getElementById(select.getAttribute('aria-describedby')!)!;
    expect(described.textContent).toBe('A chat keeps the AI config it started with. Start a new chat to use another.');
    expect(document.querySelector('[data-testid="ai-config-help-full"]')!.textContent).toBe(described.textContent);
    await send('hi');
    await until(() => turns().length === 1, 'the send');
    expect('aiConfigChoice' in turns()[0]).toBe(false);
  });

  // UX review on #3052: with no welcome turn a new chat opens empty, so it says whose move it is, and only until then.
  it('W1: a new chat with no messages says to send one; the line goes once a message is in', async () => {
    stub(() => json({ assistantMessage: 'ok' }));
    await openNewChat();
    expect(document.querySelector('[data-testid="chat-empty"]')?.textContent?.trim()).toBe('Send a message to start the chat.');
    await send('hi');
    await until(() => text().includes('ok'), 'the reply');
    expect(document.querySelector('[data-testid="chat-empty"]')).toBeNull();
  });
});
