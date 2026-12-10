import { afterEach, describe, expect, it, vi } from 'vitest';
import { startNewChat } from '$lib/test/startNewChat';
import type { ComponentProps } from 'svelte';
import { mountComponent, tick, wait, type Mounted } from '$lib/test/mountComponent';
import AgentChat from './AgentChat.svelte';
import type { ChatAiChoiceOption } from '$lib/chat-ai-choice';

/**
 * portal#1963: the chatbot model dropdown (hadron-server#3957).
 *
 *  - It lists the server's choices; a new chat preselects the App's chatbot config.
 *  - A reopened chat shows the choice stored with it.
 *  - A choice is sent (and so stored) only once the user makes one; until then the
 *    chat runs the preselected config by name and sends no `aiConfigChoice`, as today.
 *  - A config the portal can't run is shown disabled with its reason.
 */
const opt = (o: Partial<ChatAiChoiceOption> & { value: string; name: string }): ChatAiChoiceOption => ({
  provider: 'anthropic', model: 'm', isDefault: false, isAppChatbotConfig: false, unavailableReason: null, ...o,
});
const CHOICES: ChatAiChoiceOption[] = [
  opt({ value: 'default', name: 'default', provider: null, model: null, isDefault: true }),
  opt({ value: 'cfg-fast', name: 'fast', model: 'haiku' }),
  opt({ value: 'cfg-smart', name: 'smart', model: 'opus', isAppChatbotConfig: true }),
  opt({ value: 'cfg-custom', name: 'custom', model: 'k2', unavailableReason: "can't run in portal chats yet" }),
];

const bodies: Array<{ url: string; body: Record<string, unknown> }> = [];
function stub(stored: string | null = null) {
  bodies.length = 0;
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    bodies.push({ url: url.replace(/\?.*/, ''), body });
    const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (url.includes('/api/agent-chat/list')) {
      return json({ chats: [{ id: 'n-old', loc: 'chats:old', title: 'Old', conversationName: null, stageName: null, messageCount: 1, scope: 'private', aiConfigChoice: stored }] });
    }
    if (url.includes('/api/agent-chat/start')) {
      return json({ chatId: 'chats:c1', conversationName: 'c', stageName: 's', welcomeMessage: null, welcomeError: null, scope: 'private' });
    }
    if (url.includes('/api/agent-chat/resume')) {
      return json({ chat: { title: 'Old', conversationName: null, stageName: null, scope: 'private', aiConfigChoice: stored }, messages: [], hasOlder: false });
    }
    if (url.includes('/api/agent-chat/turn')) return json({ assistantMessage: 'ok' });
    return json({});
  }));
}
const select = () => document.querySelector('select#agent-chat-ai-config') as HTMLSelectElement | null;
const clickButton = (re: RegExp) => [...document.querySelectorAll('button')].find((b) => re.test(`${b.getAttribute('aria-label') ?? ''} ${b.textContent ?? ''}`))!.click();
async function send(text: string) {
  const box = document.querySelector('textarea') as HTMLTextAreaElement;
  box.value = text;
  box.dispatchEvent(new Event('input', { bubbles: true }));
  await tick();
  const before = calls('/api/agent-chat/turn');
  clickButton(/send/i);
  await until(() => calls('/api/agent-chat/turn') > before, 'the turn to be sent');
}
async function newChat() {
  const before = calls('/api/agent-chat/start');
  startNewChat();
  await until(() => calls('/api/agent-chat/start') > before, 'the new chat to start');
  // The start RESPONSE has landed once the composer is usable (it needs an active chat id).
  await until(() => (document.querySelector('textarea') as HTMLTextAreaElement | null)?.disabled === false, 'the new chat to become active');
}
const calls = (path: string) => bodies.filter((b) => b.url === path).length;
/**
 * Poll for the awaited state instead of sleeping a fixed time (portal#2005, #2003 F5): a fixed delay
 * passes on a fast machine and flakes on a slow one, and says nothing about what it waited for.
 */
async function until(ready: () => boolean, what: string, ms = 2000): Promise<void> {
  const deadline = Date.now() + ms;
  while (!ready()) {
    if (Date.now() > deadline) throw new Error(`timed out after ${ms}ms waiting for ${what}`);
    await wait(5);
  }
  await tick();
}
const listLoaded = () => until(() => calls('/api/agent-chat/list') > 0, 'the chat list to load');
const last = (path: string) => [...bodies].reverse().find((b) => b.url === path)!.body;

/**
 * Every mount is torn down in afterEach even when a poll times out before the test reaches its own
 * `unmount()`, so one timed-out test cannot leave a live component behind to fail the next one.
 */
const live = new Set<Mounted<Record<string, unknown>>>();
function mountChat(props: ComponentProps<typeof AgentChat>) {
  const m = mountComponent(AgentChat, props) as unknown as Mounted<Record<string, unknown>>;
  live.add(m);
  return m;
}
afterEach(() => {
  for (const m of live) {
    try { m.unmount(); } catch { /* already unmounted by the test */ }
  }
  live.clear();
  vi.unstubAllGlobals();
});

describe('AgentChat: the AI config dropdown (#1963)', () => {
  it('lists the choices and preselects the App chatbot config', async () => {
    stub();
    const m = mountChat({ agentId: 'a1', appId: 'app-1', aiChoices: CHOICES });
    await listLoaded();
    const s = select()!;
    expect([...s.options].map((o) => o.value)).toEqual(['default', 'cfg-fast', 'cfg-smart', 'cfg-custom']);
    expect(s.value).toBe('cfg-smart');
    m.unmount();
  });

  it('shows a config the portal cannot run as disabled, with its reason', async () => {
    stub();
    const m = mountChat({ agentId: 'a1', appId: 'app-1', aiChoices: CHOICES });
    await listLoaded();
    const custom = [...select()!.options].find((o) => o.value === 'cfg-custom')!;
    expect(custom.disabled).toBe(true);
    expect(custom.textContent).toContain("can't run in portal chats yet");
    m.unmount();
  });

  it('portal#2683: the start carries the App the chat is mounted in, and the turn does too', async () => {
    // /start refuses a request with no App and the server never searches for one, so the component is where the
    // App the page is on becomes `appId`. A change here would break every chat start.
    stub();
    const m = mountChat({ agentId: 'a1', appId: 'app-from-the-page', aiChoices: CHOICES });
    await listLoaded();
    await newChat();
    expect(last('/api/agent-chat/start').appId).toBe('app-from-the-page');
    await send('hi');
    expect(last('/api/agent-chat/turn').appId).toBe('app-from-the-page');
    m.unmount();
  });

  it('with no choice made, starts and sends no config name and no aiConfigChoice (the server resolves)', async () => {
    stub();
    const m = mountChat({ agentId: 'a1', appId: 'app-1', aiChoices: CHOICES });
    await listLoaded();
    await newChat();
    for (const body of [last('/api/agent-chat/start')]) {
      expect('configName' in body).toBe(false);
      expect('aiConfigChoice' in body).toBe(false);
    }
    await send('hi');
    expect('configName' in last('/api/agent-chat/turn')).toBe(false);
    expect('aiConfigChoice' in last('/api/agent-chat/turn')).toBe(false);
    m.unmount();
  });

  // portal#2994 C1: the server turn takes no choice, so a choice is made before the chat starts and goes with startChat.
  it('a choice made before the chat starts goes with the start by id only, never with a name (BLIND F1)', async () => {
    stub();
    const m = mountChat({ agentId: 'a1', appId: 'app-1', aiChoices: CHOICES });
    await listLoaded();
    const s = select()!;
    s.value = 'cfg-fast';
    s.dispatchEvent(new Event('change', { bubbles: true }));
    await tick();
    await newChat();
    expect(last('/api/agent-chat/start')).toMatchObject({ aiConfigChoice: 'cfg-fast' });
    expect('configName' in last('/api/agent-chat/start')).toBe(false);
    await send('hi');
    expect('aiConfigChoice' in last('/api/agent-chat/turn')).toBe(false);
    m.unmount();
  });

  // portal#1997: with no pick, the server runs the App chatbot config even when the portal can't run it, so
  // that config is what the dropdown shows, and Default stays pickable to choose the walk instead.
  const UNAVAILABLE_APP_CONFIG: ChatAiChoiceOption[] = [
    opt({ value: 'default', name: 'default', provider: null, model: null, isDefault: true }),
    opt({ value: 'cfg-fast', name: 'fast', model: 'haiku' }),
    opt({ value: 'cfg-appbot', name: 'appbot', model: 'k2', isAppChatbotConfig: true, unavailableReason: 'no key available here' }),
  ];

  it('a new chat shows the App chatbot config the turn will run, even when the portal cannot run it (#1997)', async () => {
    stub();
    const m = mountChat({ agentId: 'a1', appId: 'app-1', aiChoices: UNAVAILABLE_APP_CONFIG });
    try {
      await listLoaded();
      const s = select()!;
      expect(s.value).toBe('cfg-appbot');
      const shown = s.options[s.selectedIndex];
      expect(shown.textContent).toContain('no key available here');
      // The shown option is itself unavailable (disabled), not only labelled so; Default stays pickable.
      expect(shown.disabled).toBe(true);
      expect([...s.options].find((o) => o.value === 'default')!.disabled).toBe(false);
    } finally {
      m.unmount();
    }
  });

  it('picking Default from that shown config starts the chat with aiConfigChoice default (#1997)', async () => {
    stub();
    const m = mountChat({ agentId: 'a1', appId: 'app-1', aiChoices: UNAVAILABLE_APP_CONFIG });
    try {
      await listLoaded();
      const s = select()!;
      // Precondition: the pick below is a change FROM the shown App config, not a no-op.
      expect(s.value).toBe('cfg-appbot');
      s.value = 'default';
      s.dispatchEvent(new Event('change', { bubbles: true }));
      await tick();
      await newChat();
      expect(last('/api/agent-chat/start')).toMatchObject({ aiConfigChoice: 'default' });
    } finally {
      m.unmount();
    }
  });

  it('a reopened chat shows the choice stored with it', async () => {
    stub('cfg-fast');
    const m = mountChat({ agentId: 'a1', appId: 'app-1', aiChoices: CHOICES });
    await listLoaded();
    await until(() => [...document.querySelectorAll('button')].some((b) => /^\s*Old/.test(b.textContent ?? '')), 'the old chat to be listed');
    clickButton(/^\s*Old/);
    await until(() => calls('/api/agent-chat/resume') > 0, 'the old chat to resume');
    await until(() => select()?.value === 'cfg-fast', 'the stored choice to show');
    expect(select()!.value).toBe('cfg-fast');
    await send('hi');
    // The stored choice is the server's to apply: the turn names no config.
    expect('configName' in last('/api/agent-chat/turn')).toBe(false);
    expect('aiConfigChoice' in last('/api/agent-chat/turn')).toBe(false);
    m.unmount();
  });

  it('without choices (no App, or the list could not be read) there is no dropdown', async () => {
    stub();
    const m = mountChat({ agentId: 'a1' });
    await listLoaded();
    expect(select()).toBeNull();
    m.unmount();
  });
});
