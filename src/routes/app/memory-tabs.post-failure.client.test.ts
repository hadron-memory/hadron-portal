/**
 * portal#2751: the memory Subscriptions, Integrations and Share tabs name an `onError` on every form. A POST that
 * never got an answer must show that form's own unknown-outcome copy, never the transport text, and the form must
 * submit again. A grant or a subscription is a create (the person checks the list first); the rest are changes
 * that are safe to repeat.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { resetStubPage, setStubPage } from '$lib/test/stubs/app-stores';
import { resetNavigationGuards } from '$lib/test/stubs/app-navigation';
import { submitEnhanced, submitEnhancedWithResult, resetKitAppliedResults } from '$lib/test/stubs/app-forms';
import Subscriptions from './memories/[id]/subscriptions/+page.svelte';
import { memorySubscriptionSchema, memoryUnsubscribeSchema } from './memories/[id]/subscriptions/schema';
import Integrations from './memories/[id]/integrations/+page.svelte';
import { memoryIntegrationSchema, pushMemoryIntegrationSchema, syncMemoryIntegrationSchema } from './memories/[id]/integrations/schema';
import Share from './memories/[id]/share/+page.svelte';
import { createShareSchema, revokeShareSchema, updateShareRoleSchema } from './memories/[id]/share/schema';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  resetStubPage();
  resetKitAppliedResults();
  resetNavigationGuards();
  vi.unstubAllGlobals();
});

const networkFailure = () => ({ type: 'error', status: 500, error: new TypeError('Failed to fetch') }) as never;

async function mountSubscriptions() {
  setStubPage('https://example.test/app/memories/mem-1/subscriptions', { id: 'mem-1' });
  const form = await superValidate({ orgId: '', role: 'READER' }, zod4(memorySubscriptionSchema), { errors: false });
  const unsubscribeForm = await superValidate({ orgId: '' }, zod4(memoryUnsubscribeSchema), { errors: false });
  const subscriptions = [{ id: 's1', role: 'READER', organization: { id: 'org-2', name: 'Beta', urn: 'hrn:org:beta.com' } }];
  return mountComponent(Subscriptions as never, {
    data: { graph: { name: 'Public memory', class: 'user', subscriptions }, form, unsubscribeForm, targets: [{ id: 'org-3', name: 'Gamma', urn: 'hrn:org:gamma.com' }] },
    form: null,
  } as never) as Mounted<Record<string, unknown>>;
}

async function mountIntegrations() {
  setStubPage('https://example.test/app/memories/mem-1/integrations', { id: 'mem-1' });
  const form = await superValidate({ source: '', readBranch: '', writeBranch: '' }, zod4(memoryIntegrationSchema), { errors: false });
  const syncForm = await superValidate({}, zod4(syncMemoryIntegrationSchema), { errors: false });
  const pushForm = await superValidate({}, zod4(pushMemoryIntegrationSchema), { errors: false });
  return mountComponent(Integrations as never, {
    data: { graph: { name: 'Notes', syncStatus: null, lastSyncedAt: null, lastSyncReport: null, syncError: null }, form, syncForm, pushForm },
    form: null,
  } as never) as Mounted<Record<string, unknown>>;
}

async function mountShare() {
  setStubPage('https://example.test/app/memories/mem-1/share', { id: 'mem-1' });
  const [createForm, roleForm, revokeForm] = await Promise.all([
    superValidate({ granteeRef: '', role: 'reader' as const }, zod4(createShareSchema), { errors: false }),
    superValidate(zod4(updateShareRoleSchema), { errors: false }),
    superValidate(zod4(revokeShareSchema), { errors: false }),
  ]);
  const shares = [{
    role: 'reader', createdAt: '1789430400000', updatedAt: null,
    grantee: { id: 'u-a', urn: 'hrn:user:alpha', handle: 'alpha', name: 'alpha', email: null, avatarUrl: null },
    grantor: { id: 'owner-1', urn: 'hrn:user:holger', handle: 'holger', name: 'Holger' },
  }];
  return mountComponent(Share as never, {
    data: {
      shareMemory: { id: 'mem-1', name: 'Notes', urn: 'hrn:mem:acme.com:notes', class: 'personal', userId: 'owner-1', shareable: true, canSeeShares: true, shares },
      shares, user: { id: 'owner-1', handle: 'holger', roles: [] }, createForm, roleForm, revokeForm,
    },
    form: null,
  } as never) as Mounted<Record<string, unknown>>;
}

const click = (el: Element | undefined | null) => { (el as HTMLElement).click(); flushSync(); };
/** The revoke form only exists after the row menu and the confirm click. */
function openRevoke(root: HTMLElement) {
  click(root.querySelector('button[aria-label^="Actions for"]'));
  click([...root.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent?.trim() === 'Remove access'));
}

const cases: ReadonlyArray<readonly [string, () => Promise<Mounted<Record<string, unknown>>>, string, string, ((root: HTMLElement) => void)?]> = [
  ['subscribe', mountSubscriptions, 'form[action="?/subscribe"]', "We couldn't confirm that the subscription was created. Check the subscriptions on this page before you try again"],
  ['unsubscribe', mountSubscriptions, 'form[action="?/unsubscribe"]', "We couldn't confirm that the subscription was removed. You can try again."],
  ['integration settings', mountIntegrations, 'form[action="?/update"]', "We couldn't confirm that your integration settings were saved. You can try again."],
  ['sync from git', mountIntegrations, 'form[action="?/sync"]', "We couldn't confirm that the sync ran. You can try again."],
  ['push to git', mountIntegrations, 'form[action="?/pushToGit"]', "We couldn't confirm that the push ran. You can try again."],
  ['share grant', mountShare, 'form[action="?/createShare"]', "We couldn't confirm that the grant was created. Check the people listed on this page before you try again"],
  ['share role', mountShare, 'form[action="?/updateShareRole"]', "We couldn't confirm that the role was changed. You can try again."],
  ['share revoke', mountShare, 'form[action="?/revokeShare"]', "We couldn't confirm that access was removed. You can try again.", openRevoke],
];

describe('a memory tab form whose POST fails at the network layer', () => {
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
