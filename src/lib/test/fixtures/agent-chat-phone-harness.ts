// portal#2088: the real AgentChat with the compiled stylesheet in real Chromium.
// The chat API is answered here with synthetic data; no server, provider or
// signed-in route is involved. The runner swaps `$app/navigation` for the
// recorder, so `navigationCalls` shows every URL sync the component makes.
import { mount, unmount } from 'svelte';
import AgentChat from '$lib/components/AgentChat.svelte';
import { navigationCalls } from '$lib/test/stubs/app-navigation';

export const LONG_TOKEN = 'unbroken'.repeat(24);
/** portal#2215: an AI config name far wider than a phone, to stress the composer row. */
export const LONG_CONFIG_NAME = ['Regional volunteer onboarding assistant with extended context and scheduling tools', 'Regional volunteer onboarding assistant with extended context and scheduling tools'].join(' / ');
const CHATS = [
  {
    id: 'chat-a',
    loc: 'chats:a',
    title: 'Planning the spring onboarding for the regional volunteer teams',
    conversationName: 'Volunteer onboarding conversation',
    stageName: 'Collecting availability and preferred locations',
    messageCount: 3,
    createdAt: '2026-11-01T00:00:00Z',
    lastMessageAt: '2026-11-01T00:05:00Z',
    scope: 'private',
    createdBy: 'user-fixture',
    aiConfigChoice: null,
  },
  {
    id: 'chat-b',
    loc: 'chats:b',
    title: 'Second chat',
    conversationName: null,
    stageName: null,
    messageCount: 1,
    createdAt: '2026-11-01T00:00:00Z',
    lastMessageAt: null,
    scope: 'shared',
    createdBy: 'user-fixture',
    aiConfigChoice: null,
  },
];
const MESSAGES = [
  { role: 'assistant', content: 'Welcome! Which weeks work best for your team this spring?', seq: 1, createdAt: '2026-11-01T00:00:00Z' },
  { role: 'user', content: `Here is the reference you asked for: ${LONG_TOKEN}`, seq: 2, createdAt: '2026-11-01T00:01:00Z' },
  { role: 'assistant', content: `Thanks. I noted ${LONG_TOKEN} and will use it for the schedule.`, seq: 3, createdAt: '2026-11-01T00:02:00Z' },
];
export const START_REFUSAL =
  'This chat could not be started because the App has no AI configuration that this agent may use right now. Ask an App manager to add one, then try again.';

export type AgentChatFixture = {
  stop: () => void;
  calls: Record<string, number>;
  navigationCalls: typeof navigationCalls;
  /** Hold the next delete answers until the returned function is called. */
  holdDelete: () => () => void;
  /**
   * Make the next delete fail (portal#2104), once: `network` rejects as a
   * dropped connection does, `json` answers 500 with `{error}`, `text` answers
   * 500 with a body that isn't JSON. The chat stays listed. `message` replaces the `json` refusal's text, so a test
   * can give the list's error the same words as a chat's own (blind review on #3052).
   */
  failDelete: (kind: DeleteFailure, message?: string) => void;
  /** Make the next turn reject as a dropped connection does, once (#2110). */
  failTurn: () => void;
  /**
   * Hold the next rename's answer until the returned release is called
   * (portal#2173), so a test can change pane in between. Pair with
   * `failTitle` to make the released answer a refusal. Needs `rowActions`.
   */
  holdTitle: () => () => void;
  /** Make the next rename answer 500 with `{error: TITLE_REFUSAL}`, once (portal#2173). Needs `rowActions`. */
  failTitle: () => void;
  /** The AI config name this mount seeded (the long one under `longConfigName`). */
  configName: string;
};

export type DeleteFailure = 'network' | 'json' | 'text';
export const DELETE_REFUSAL = 'Delete refused';
export const TURN_REFUSAL = 'Another reply in this chat is still being written. Wait for it to finish, then send again.';
export const TITLE_REFUSAL = 'Rename refused';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/**
 * `rowActions` (portal#2098) answers rename and delete from a per-mount copy
 * of the chats, so the row actions can be driven end to end; their calls are
 * counted as `title` and `delete`, never as `writes`.
 */
export function mountAgentChat(target: HTMLElement, options: { refuseStart?: boolean; rowActions?: boolean; shortTitle?: boolean; transcriptHeight?: boolean; longConfigName?: boolean } = {}): AgentChatFixture {
  const chats = (options.transcriptHeight ? CHATS.slice(0, 1) : CHATS).map((c) => ({ ...c }));
  const messages = options.transcriptHeight
    ? [{ role: 'user', content: 'Can we plan the next session?', seq: 1 },
       { role: 'assistant', content: 'Yes, let’s plan the next session.', seq: 2 }]
    : MESSAGES;
  if (options.shortTitle) {
    // Loc can change when a real node moves; this seeded fixture never moves
    // its chats, so loc is stable here even if the seed array is reordered.
    // The one-chat transcript-height seed has no chats:b; there shortTitle is a
    // no-op, as it was on main. Every other seed must hold it.
    const chat = chats.find(c => c.loc === 'chats:b');
    if (!chat && !options.transcriptHeight) throw new Error('short-title fixture requires chats:b');
    if (chat) chat.title = 'Hi';
  }
  navigationCalls.length = 0;
  // The recorder only records. SvelteKit's replaceState also changes the
  // address, and AgentChat reads `window.location` live before each sync, so
  // apply recorded replaceState calls to the real history as Kit would.
  const record = navigationCalls.push.bind(navigationCalls);
  navigationCalls.push = (...entries) => {
    for (const entry of entries)
      if (entry.fn === 'replaceState') history.replaceState(history.state, '', String(entry.args[0]));
    return record(...entries);
  };
  const calls: Record<string, number> = { list: 0, resume: 0, start: 0, writes: 0, title: 0, delete: 0 };
  // A held delete answers only once released, so a test can act in between.
  // One hold at a time (portal#2165): a repeated hold while one is active is
  // ignored and gets the same release, so no waiter is orphaned; a release is
  // spent after its first call and can never clear or resolve a newer hold.
  let deleteHold: { promise: Promise<void>; release: () => void } | null = null;
  const holdDelete = () => {
    if (deleteHold) return deleteHold.release;
    let resolve = () => {};
    const promise = new Promise<void>((r) => (resolve = r));
    const hold = {
      promise,
      release: () => {
        if (deleteHold !== hold) return;
        deleteHold = null;
        resolve();
      },
    };
    deleteHold = hold;
    return hold.release;
  };
  let deleteFailure: DeleteFailure | null = null;
  let deleteRefusal = DELETE_REFUSAL;
  const failDelete = (kind: DeleteFailure, message = DELETE_REFUSAL) => {
    deleteFailure = kind;
    deleteRefusal = message;
  };
  let turnFailure = false;
  const failTurn = () => {
    turnFailure = true;
  };
  let titleGate: Promise<void> | null = null;
  const holdTitle = () => {
    if (!options.rowActions) throw new Error('holdTitle requires rowActions');
    let release = () => {};
    titleGate = new Promise<void>((resolve) => (release = resolve));
    return () => {
      titleGate = null;
      release();
    };
  };
  let titleFailure = false;
  const failTitle = () => {
    if (!options.rowActions) throw new Error('failTitle requires rowActions');
    titleFailure = true;
  };
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/api/agent-chat/list')) {
      calls.list++;
      return json({ chats });
    }
    if (url.includes('/api/agent-chat/resume')) {
      calls.resume++;
      const { chatId } = JSON.parse(String(init?.body ?? '{}'));
      const chat = chats.find((c) => c.loc === chatId);
      if (!chat) return json({ error: 'Chat not found' }, 404);
      return json({ chat, messages, hasOlder: false });
    }
    if (url.includes('/api/agent-chat/start')) {
      calls.start++;
      if (options.refuseStart) return json({ error: START_REFUSAL }, 400);
      return json({ chatId: 'chats:a', conversationName: CHATS[0].conversationName, stageName: CHATS[0].stageName, scope: 'private', welcomeMessage: 'Welcome back.' });
    }
    if (options.rowActions && url.includes('/api/agent-chat/title')) {
      calls.title++;
      if (titleGate) await titleGate;
      if (titleFailure) {
        titleFailure = false;
        return json({ error: TITLE_REFUSAL }, 500);
      }
      const { chatId, title } = JSON.parse(String(init?.body ?? '{}'));
      const chat = chats.find((c) => c.loc === chatId);
      if (!chat) return json({ error: 'Chat not found' }, 404);
      chat.title = title;
      return json({ ok: true });
    }
    if (options.rowActions && url.includes('/api/agent-chat/delete')) {
      calls.delete++;
      if (deleteHold) await deleteHold.promise;
      const failure = deleteFailure;
      deleteFailure = null;
      if (failure === 'network') throw new TypeError('Failed to fetch');
      if (failure === 'json') return json({ error: deleteRefusal }, 500);
      if (failure === 'text') return new Response('Internal Server Error', { status: 500, headers: { 'Content-Type': 'text/plain' } });
      const { chatId } = JSON.parse(String(init?.body ?? '{}'));
      const at = chats.findIndex((c) => c.loc === chatId);
      if (at < 0) return json({ error: 'Chat not found' }, 404);
      chats.splice(at, 1);
      return json({ ok: true });
    }
    // Turns are not modelled; only a failed one is (#2110). Since portal#2994 a dropped connection is retried with the
    // same key and recovers, so a chat's own error is a refusal the route threw before anything was written.
    if (turnFailure && url.includes('/api/agent-chat/turn')) {
      turnFailure = false;
      calls.writes++;
      return json({ error: TURN_REFUSAL, code: 'turnBusy', retryable: true }, 409);
    }
    // The served-prompt strip reads its records for the open chat: none here.
    if (url.includes('/api/served-prompts')) return json({ items: [], total: 0, offset: 0 });
    // Reads the fixture does not model answer 404. Writes
    // (rename, delete, turn) should never happen here: Back is view
    // navigation and must send nothing, so every non-GET is counted.
    if ((init?.method ?? 'GET').toUpperCase() !== 'GET') calls.writes++;
    // Say so (portal#2104): the answer never reaches the network, so without
    // this a call the fixture doesn't model passes every oracle unnoticed.
    console.error(`agent-chat fixture: unmodelled ${init?.method ?? 'GET'} ${url}`);
    return json({ error: 'not in fixture' }, 404);
  };
  const component = mount(AgentChat, {
    target,
    props: {
      agentId: 'agent-fixture',
      appId: 'app-fixture',
      uploadMemoryId: 'memory-fixture',
      // longConfigName flips isDefault off: a default choice is labelled just
      // "Default", which would hide the long name. The value stays 'default', so the
      // picker still seeds to this option; the transcript-height probe asserts it is selected.
      aiChoices: [
        { value: 'default', name: options.longConfigName ? LONG_CONFIG_NAME : 'Default', provider: 'synthetic', model: 'fixture-model', isDefault: !options.longConfigName, unavailableReason: null },
      ] as never,
    },
  });
  return { stop: () => unmount(component), calls, navigationCalls, holdDelete, failDelete, failTurn, failTitle, holdTitle, configName: options.longConfigName ? LONG_CONFIG_NAME : 'Default' };
}
