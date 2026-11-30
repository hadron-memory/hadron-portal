/**
 * portal#2751: the org Memories, Agents, Apps and Exchange inbox forms name an `onError` on every form. A POST
 * that never got an answer must show that form's own unknown-outcome copy, never the transport text, and the
 * form must submit again. A subscription is a create (the person checks the list first), a reply is a send
 * (nobody can look it up), the rest are changes that are safe to repeat.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { resetStubPage, setStubPage } from '$lib/test/stubs/app-stores';
import { resetNavigationGuards } from '$lib/test/stubs/app-navigation';
import { submitEnhanced, submitEnhancedWithResult, resetKitAppliedResults } from '$lib/test/stubs/app-forms';
import Memories from './[id]/memories/+page.svelte';
import { deleteOrgMemorySchema, orgMemorySubscribeSchema, syncOrgMemoriesSchema, unsubscribeOrgMemorySchema } from './[id]/memories/schema';
import Agents from './[id]/agents/+page.svelte';
import { orgAgentSubscribeSchema, orgAgentUnsubscribeSchema } from './[id]/agents/schema';
import Apps from './[id]/apps/+page.svelte';
import { deleteOrgAppSchema } from './[id]/apps/schema';
import Exchange from './[id]/exchange/[connectionId]/+page.svelte';
import { moveExchangeMessageSchema, replyExchangeMessageSchema } from './[id]/exchange/[connectionId]/schema';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  resetStubPage();
  resetKitAppliedResults();
  resetNavigationGuards();
  vi.unstubAllGlobals();
});

const networkFailure = () => ({ type: 'error', status: 500, error: new TypeError('Failed to fetch') }) as never;
const validated = (schema: unknown) => superValidate(zod4(schema as never), { errors: false });

/** Sync, delete and unsubscribe sit on the org tab; the subscribe form on the subscriptions tab. */
async function mountMemories(initialTab: 'org' | 'subscriptions' = 'org') {
  setStubPage('https://example.test/app/orgs/org-1/memories', { id: 'org-1' });
  const [subscribeForm, deleteForm, syncAllForm, unsubscribeForm] = await Promise.all(
    [orgMemorySubscribeSchema, deleteOrgMemorySchema, syncOrgMemoriesSchema, unsubscribeOrgMemorySchema].map(validated),
  );
  return mountComponent(Memories as never, {
    data: {
      org: { id: 'org-1', name: 'Acme', memories: [], subscriptions: [] },
      systemMemories: [], personalMemories: [], initialTab,
      availableMemories: [{ id: 'pub-1', name: 'Public One', urn: 'hrn:mem:other.com:pub', visibility: 'PUBLIC', description: null }],
      subscribeForm, deleteForm, syncAllForm, unsubscribeForm,
    },
    form: null,
  } as never) as Mounted<Record<string, unknown>>;
}

async function mountAgents() {
  setStubPage('https://example.test/app/orgs/org-1/agents', { id: 'org-1' });
  return mountComponent(Agents as never, {
    data: {
      org: { id: 'org-1', name: 'Acme', agents: [] }, installedByAgent: {}, subscribedGrants: [], subscribablePublicAgents: [],
      subscribeForm: await validated(orgAgentSubscribeSchema), unsubscribeForm: await validated(orgAgentUnsubscribeSchema),
    },
    form: null,
  } as never) as Mounted<Record<string, unknown>>;
}

async function mountApps() {
  setStubPage('https://example.test/app/orgs/org-1/apps', { id: 'org-1' });
  const app = { id: 'a1', name: 'Alpha', urn: 'hrn:app:acme.com:a1', appType: 'WORKSTATION', createdAt: '2026-10-01T00:00:00.000Z', agent: null, agents: [], memberCount: 1, surfaces: [] };
  return mountComponent(Apps as never, {
    data: { org: { id: 'org-1', name: 'Acme' }, apps: [app], deleteForm: await validated(deleteOrgAppSchema) },
    form: null,
  } as never) as Mounted<Record<string, unknown>>;
}

async function mountExchange() {
  setStubPage('https://example.test/app/orgs/org-1/exchange/c1', { id: 'org-1', connectionId: 'c1' });
  const messages = [{ id: 'msg-1', from: 'sender@example.com', subject: 'Hello', bodyPreview: 'hi', body: null, isRead: true, hasAttachments: false, receivedDateTime: '2026-10-01T00:00:00.000Z' }];
  return mountComponent(Exchange as never, {
    data: {
      org: { id: 'org-1', name: 'Acme' }, connection: { id: 'c1', mailboxEmail: 'box@example.com', displayName: null }, messages, loadError: null,
      replyForm: await validated(replyExchangeMessageSchema), moveForm: await validated(moveExchangeMessageSchema),
    },
    form: null,
  } as never) as Mounted<Record<string, unknown>>;
}

const click = (el: Element | undefined | null) => { (el as HTMLElement).click(); flushSync(); };
/** The inbox row opens on a click; the reply composer on a second click. */
const openMessage = (root: HTMLElement) => click(root.querySelector('div.divide-y button'));
const openReply = (root: HTMLElement) => {
  openMessage(root);
  click([...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Reply'));
};

const cases: ReadonlyArray<readonly [string, () => Promise<Mounted<Record<string, unknown>>>, string, string, ((root: HTMLElement) => void)?]> = [
  ['memories: subscribe', () => mountMemories('subscriptions'), 'form[action="?/subscribe"]', "We couldn't confirm that the subscription was created. Check the subscribed memories on this page before you try again"],
  ['memories: sync all', mountMemories, 'form[action="?/syncAll"]', "We couldn't confirm that the sync started. You can try again."],
  ['memories: delete', mountMemories, 'form[action="?/delete"]', "We couldn't confirm that the memory was removed. You can try again."],
  ['memories: unsubscribe', mountMemories, 'form[action="?/unsubscribe"]', "We couldn't confirm that the memory was unsubscribed. You can try again."],
  ['agents: subscribe', mountAgents, 'form[action="?/subscribe"]', "We couldn't confirm that the subscription was created. Check the subscribed agents on this page before you try again"],
  ['agents: unsubscribe', mountAgents, 'form[action="?/unsubscribe"]', "We couldn't confirm that the agent was unsubscribed. You can try again."],
  ['apps: delete', mountApps, 'form[action="?/delete"]', "We couldn't confirm that the app was deleted. You can try again."],
  ['exchange: reply', mountExchange, 'form[action="?/reply"]', "We couldn't confirm that your reply was sent. Sending it again may deliver it twice.", openReply],
  ['exchange: move', mountExchange, 'form[action="?/move"]', "We couldn't confirm that the message was moved. You can try again.", openMessage],
];

describe('an org tab form whose POST fails at the network layer', () => {
  for (const [name, mount, selector, copy, before] of cases) {
    it(`${name}: shows the unknown-outcome copy, not the transport text, and can submit again`, async () => {
      const m = await mount();
      mounted.push(m);
      await tick(4);
      flushSync();
      before?.(m.target);
      const form = m.target.querySelector<HTMLFormElement>(selector)!;
      expect(form).not.toBeNull();
      const thrown: unknown[] = [];
      await submitEnhancedWithResult(form, networkFailure()).catch((e) => thrown.push(e));
      await tick(3);
      expect(thrown).toEqual([]);
      expect(m.target.textContent).toContain(copy);
      expect(m.target.textContent).not.toContain('Failed to fetch');
      expect((await submitEnhanced(form)).cancelled).toBe(false);
    });
  }
});
