import { describe, it, expect } from 'vitest';
import type { Chat } from '$lib/types';
import { hasPersonalChatRequest, resolveActiveChatFromUrl } from './agent-chat-helpers.js';

function chat(loc: string): Chat {
  return {
    id: loc,
    loc,
    title: '',
    conversationName: null,
    stageName: null,
    messageCount: 0,
    createdAt: '',
    lastMessageAt: null,
    scope: 'private',
    createdBy: null,
  };
}

describe('resolveActiveChatFromUrl', () => {
  it('returns the chat id when ?chat=<id> matches a persisted chat', () => {
    const url = new URL('http://localhost/x?chat=chat-1');
    expect(resolveActiveChatFromUrl(url, [chat('chat-1'), chat('chat-2')])).toBe('chat-1');
  });

  it('returns null when the URL has no ?chat param', () => {
    const url = new URL('http://localhost/x');
    expect(resolveActiveChatFromUrl(url, [chat('chat-1')])).toBeNull();
  });

  it('returns null when ?chat=<id> refers to a chat not in the list (e.g. deleted)', () => {
    const url = new URL('http://localhost/x?chat=gone');
    expect(resolveActiveChatFromUrl(url, [chat('chat-1')])).toBeNull();
  });

  it('returns null on empty list even when ?chat is set', () => {
    const url = new URL('http://localhost/x?chat=chat-1');
    expect(resolveActiveChatFromUrl(url, [])).toBeNull();
  });
});

describe('constrained App legacy resolution', () => {
  const legacy = new URL('https://example.test/app/apps/app?chat=chat-1');
  it('recovers only when the App proves its selector is unresolved', () => {
    expect(resolveActiveChatFromUrl(legacy, [chat('chat-1')], { appChat: true, allowLegacyAppChat: true })).toBe('chat-1');
    expect(resolveActiveChatFromUrl(legacy, [chat('chat-1')], { appChat: true })).toBeNull();
  });
  it('never looks beyond the filtered personal list', () => {
    expect(resolveActiveChatFromUrl(legacy, [chat('other')], { appChat: true, allowLegacyAppChat: true })).toBeNull();
  });
  it('does not reinterpret an explicit nonempty personal parameter', () => {
    for (const value of ['other', ' ', ' chat-1', 'chat-1 ']) {
      const url = new URL(legacy); url.searchParams.set('agentChat', value);
      expect(resolveActiveChatFromUrl(url, [chat('chat-1')], { appChat: true, allowLegacyAppChat: true })).toBeNull();
    }
  });
  it('does not reinterpret when a repeated personal parameter has a nonempty copy', () => {
    const url = new URL(legacy); url.searchParams.append('agentChat', ''); url.searchParams.append('agentChat', 'other');
    expect(resolveActiveChatFromUrl(url, [chat('chat-1')], { appChat: true, allowLegacyAppChat: true })).toBeNull();
  });
  it('treats an exactly empty personal parameter as absent (portal#2188)', () => {
    const url = new URL(legacy); url.searchParams.set('agentChat', '');
    expect(resolveActiveChatFromUrl(url, [chat('chat-1')], { appChat: true, allowLegacyAppChat: true })).toBe('chat-1');
    expect(resolveActiveChatFromUrl(url, [chat('chat-1')], { appChat: true })).toBeNull();
    expect(resolveActiveChatFromUrl(url, [chat('other')], { appChat: true, allowLegacyAppChat: true })).toBeNull();
  });
});

describe('hasPersonalChatRequest (portal#2188)', () => {
  const at = (q: string) => new URL(`https://example.test/app/apps/app${q}`);
  it('is false for absent and exactly empty', () => {
    expect(hasPersonalChatRequest(at(''))).toBe(false);
    expect(hasPersonalChatRequest(at('?agentChat='))).toBe(false);
    expect(hasPersonalChatRequest(at('?agentChat'))).toBe(false);
    expect(hasPersonalChatRequest(at('?agentChat=&agentChat='))).toBe(false);
  });
  it('is true for any nonempty value, whitespace included, with no trimming', () => {
    for (const v of ['x', '%20', '%20x', 'x%20', '+']) expect(hasPersonalChatRequest(at(`?agentChat=${v}`))).toBe(true);
  });
  it('is true when any repeated copy is nonempty', () => {
    expect(hasPersonalChatRequest(at('?agentChat=&agentChat=x'))).toBe(true);
    expect(hasPersonalChatRequest(at('?agentChat=x&agentChat='))).toBe(true);
  });
});
