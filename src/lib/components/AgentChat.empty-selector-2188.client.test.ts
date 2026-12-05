import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountComponent, tick } from '$lib/test/mountComponent';
import { navigationCalls, resetNavigationCalls } from '$lib/test/stubs/app-navigation';
import AgentChat from './AgentChat.svelte';

// portal#2188: on an App, an exactly empty `agentChat=` is no personal-chat request.
const loc = 'chats:mine';
const persisted = { id: 'c1', loc, title: 'Personal', conversationName: null, stageName: null,
  messageCount: 0, createdAt: '', lastMessageAt: null, scope: 'private', createdBy: null };
function stub(listStatus = 200) {
  const calls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const path = String(input); calls.push(path);
    if (path.includes('/list')) return listStatus === 200
      ? new Response(JSON.stringify({ chats: [persisted] }))
      : new Response('{}', { status: listStatus });
    if (path.includes('/resume')) return new Response(JSON.stringify({ chat: persisted, messages: [] }));
    throw new Error(`Unexpected fetch: ${path}`);
  }));
  return calls;
}
const NOTICE = 'That chat isn’t available';
const resumes = (calls: string[]) => calls.filter((c) => c.includes('/resume')).length;
afterEach(() => { vi.unstubAllGlobals(); resetNavigationCalls(); });

describe('portal#2188: empty App agentChat selector', () => {
  it.each(['', '&agentChat=', '&agentChat'])('shows no notice and resumes nothing for %j', async (extra) => {
    const calls = stub();
    window.history.replaceState({}, '', `/app/apps/app?tab=chats&chat=agent+chat${extra}&keep=yes`);
    const m = mountComponent(AgentChat, { agentId: 'agent', appId: 'app' });
    await vi.waitFor(() => expect(document.body.textContent).toContain('Personal'));
    await tick(6);
    expect(document.body.textContent).not.toContain(NOTICE);
    expect(resumes(calls)).toBe(0);
    expect(navigationCalls.filter((c) => c.fn === 'replaceState')).toEqual([]);
    m.unmount();
  });

  it('lets an empty agentChat behave as absence for a proven legacy recovery', async () => {
    const calls = stub();
    const resolved = vi.fn();
    window.history.replaceState({}, '', `/app/apps/app?chat=${encodeURIComponent(loc)}&agentChat=`);
    const m = mountComponent(AgentChat, { agentId: 'agent', appId: 'app', allowLegacyAppChat: true, onLegacyChatResolved: resolved });
    await vi.waitFor(() => expect(resolved).toHaveBeenCalledExactlyOnceWith('app'));
    expect(resumes(calls)).toBe(1);
    m.unmount();
  });

  it('does not recover legacy without the proof, empty or not', async () => {
    const calls = stub();
    window.history.replaceState({}, '', `/app/apps/app?chat=${encodeURIComponent(loc)}&agentChat=`);
    const m = mountComponent(AgentChat, { agentId: 'agent', appId: 'app' });
    await vi.waitFor(() => expect(document.body.textContent).toContain('Personal'));
    await tick(6);
    expect(resumes(calls)).toBe(0);
    m.unmount();
  });

  it('still reloads a valid nonempty loc', async () => {
    const calls = stub();
    window.history.replaceState({}, '', `/app/apps/app?tab=chats&chat=agent+chat&agentChat=${encodeURIComponent(loc)}`);
    const m = mountComponent(AgentChat, { agentId: 'agent', appId: 'app' });
    await vi.waitFor(() => expect(resumes(calls)).toBe(1));
    expect(document.body.textContent).not.toContain(NOTICE);
    m.unmount();
  });

  it.each(['%20', '+', `%20${encodeURIComponent(loc)}`, `${encodeURIComponent(loc)}%20`, 'missing'])(
    'keeps the notice, clears the value and resumes nothing for nonempty %s', async (value) => {
      const calls = stub();
      window.history.replaceState({}, '', `/app/apps/app?tab=chats&chat=agent+chat&agentChat=${value}`);
      const m = mountComponent(AgentChat, { agentId: 'agent', appId: 'app' });
      await vi.waitFor(() => expect(document.body.textContent).toContain(NOTICE));
      expect(resumes(calls)).toBe(0);
      const cleared = new URL(String(navigationCalls.find((c) => c.fn === 'replaceState')!.args[0]));
      expect(cleared.searchParams.has('agentChat')).toBe(false);
      m.unmount();
    });

  it('keeps an empty value in place when the list fails (no rewrite, no widening)', async () => {
    const calls = stub(503);
    window.history.replaceState({}, '', '/app/apps/app?tab=chats&chat=agent+chat&agentChat=');
    const m = mountComponent(AgentChat, { agentId: 'agent', appId: 'app' });
    await vi.waitFor(() => expect(document.body.textContent).toContain('Failed to load chats'));
    await tick(6);
    expect(document.body.textContent).not.toContain(NOTICE);
    expect(resumes(calls)).toBe(0);
    expect(navigationCalls.filter((c) => c.fn === 'replaceState')).toEqual([]);
    m.unmount();
  });

  it('leaves non-App semantics alone: an empty chat param still clears', async () => {
    stub();
    window.history.replaceState({}, '', '/app/agents/agent?chat=&keep=yes');
    const m = mountComponent(AgentChat, { agentId: 'agent' });
    await vi.waitFor(() => expect(navigationCalls.some((c) => c.fn === 'replaceState')).toBe(true));
    const cleared = navigationCalls.find((c) => c.fn === 'replaceState');
    expect(cleared).toBeDefined();
    expect(new URL(String(cleared!.args[0])).searchParams.has('chat')).toBe(false);
    m.unmount();
  });
});
