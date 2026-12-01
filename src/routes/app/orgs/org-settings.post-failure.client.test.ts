/**
 * portal#2751: the org overview, Members and Integrations forms name an `onError` on every form. A POST that
 * never got an answer must show that form's own unknown-outcome copy, never the transport text, and the form
 * must submit again. An add or a connect is a create (the person checks the list first); the rest are changes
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
import Overview from './[id]/+page.svelte';
import { orgProfileSchema } from './[id]/schema';
import Members from './[id]/members/+page.svelte';
import { addOrgMemberSchema, impersonateMemberSchema, inviteMemberSchema, leaveOrgSchema, removeOrgMemberSchema, updateOrgMemberSchema } from './[id]/members/schema';
import Integrations from './[id]/integrations/+page.svelte';
import { connectExchangeSchema, deleteExchangeConnectionSchema, githubAppCredentialsSchema, githubInstallationSchema, testExchangeConnectionSchema, unlinkGithubSchema } from './[id]/integrations/schema';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  resetStubPage();
  resetKitAppliedResults();
  resetNavigationGuards();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const networkFailure = () => ({ type: 'error', status: 500, error: new TypeError('Failed to fetch') }) as never;
/** `data` makes the form valid, so superforms' client validation does not cancel the submit before the POST. */
const validated = (schema: unknown, data: Record<string, unknown> = {}) => superValidate(data as never, zod4(schema as never), { errors: false });
const click = (el: Element | undefined | null) => { (el as HTMLElement).click(); flushSync(); };

const member = (id: string, name: string, role: string) => ({
  role, user: { id, name, handle: id, email: null, githubUsername: null, avatarUrl: null },
});

async function mountOverview() {
  setStubPage('https://example.test/app/orgs/org-1', { id: 'org-1' });
  return mountComponent(Overview as never, {
    data: {
      org: { id: 'org-1', name: 'Acme', urn: 'hrn:org:acme', members: [member('me', 'Me', 'OWNER')], createdAt: '2026-01-01T00:00:00Z' },
      currentUserId: 'me', form: await validated(orgProfileSchema), signing: { kind: 'ok', required: false, enforced: false, deploymentSigns: true },
    },
    form: null,
  } as never) as Mounted<Record<string, unknown>>;
}

async function mountMembers(members = [member('me', 'Me', 'OWNER'), member('u2', 'Ada', 'CONTRIBUTOR'), member('u3', 'Bo', 'OWNER')]) {
  setStubPage('https://example.test/app/orgs/org-1/members', { id: 'org-1' });
  const [addForm, updateForm, removeForm, leaveForm, impersonateForm, inviteForm] = await Promise.all(
    [addOrgMemberSchema, updateOrgMemberSchema, removeOrgMemberSchema, leaveOrgSchema, impersonateMemberSchema, inviteMemberSchema]
      .map((schema, i) => validated(schema, i === 0 ? { userId: 'u2', role: 'READER' } : i === 1 ? { userId: 'u2', role: 'READER' } : i === 2 || i === 4 ? { userId: 'u2' } : {})),
  );
  return mountComponent(Members as never, {
    data: { org: { id: 'org-1', name: 'Acme', members }, currentUserId: 'me', isImpersonating: false, users: [], addForm, updateForm, removeForm, leaveForm, impersonateForm, inviteForm },
    form: null,
  } as never) as Mounted<Record<string, unknown>>;
}

async function mountIntegrations(linked: boolean) {
  setStubPage('https://example.test/app/orgs/org-1/integrations', { id: 'org-1' });
  const [githubAppForm, githubInstallationForm, unlinkGithubForm, connectExchangeForm, testExchangeConnectionForm, deleteExchangeConnectionForm] = await Promise.all(
    [githubAppCredentialsSchema, githubInstallationSchema, unlinkGithubSchema, connectExchangeSchema, testExchangeConnectionSchema, deleteExchangeConnectionSchema]
      .map((schema, i) => validated(schema, i === 0 ? { appId: '123', privateKey: 'key' } : i === 1 ? { installationId: '456' } : i >= 4 ? { connectionId: 'ex1' } : {})),
  );
  return mountComponent(Integrations as never, {
    data: {
      org: {
        id: 'o1', name: 'Acme', urn: 'hrn:org:acme.com', members: [], githubAppId: '123', hasGithubAppPrivateKey: true, githubInstallationId: linked ? 456 : null,
        exchangeConnections: [{ id: 'ex1', displayName: 'Exchange', mailboxEmail: 'synthetic@example.invalid', syncStatus: 'OK', urn: 'hrn:aiconf:acme.com:org:ex' }],
      },
      currentUserId: 'u1', configs: [], configsError: null,
      githubAppForm, githubInstallationForm, unlinkGithubForm, connectExchangeForm, testExchangeConnectionForm, deleteExchangeConnectionForm,
    },
    form: null,
  } as never) as Mounted<Record<string, unknown>>;
}

const openGithubPanel = (root: HTMLElement) => click([...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Edit'));
const openExchangeSetup = (root: HTMLElement) => {
  const select = root.querySelector<HTMLSelectElement>('#addIntegration')!;
  select.value = 'exchange';
  select.dispatchEvent(new Event('change', { bubbles: true }));
  flushSync();
  click([...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Configure'));
};
const edit = (root: HTMLElement) => click([...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Edit'));

const cases: ReadonlyArray<readonly [string, () => Promise<Mounted<Record<string, unknown>>>, string, string, ((root: HTMLElement) => void)?]> = [
  ['overview: update', mountOverview, 'form[action="?/update"]', "We couldn't confirm that the organization was updated. You can try again.", edit],
  ['members: add', () => mountMembers(), 'form[action="?/add"]', "We couldn't confirm that the member was created. Check the members on this page before you try again"],
  ['members: change role', () => mountMembers(), 'form[action="?/update"]', "We couldn't confirm that the role was changed. You can try again."],
  ['members: impersonate', () => mountMembers(), 'form[action="?/impersonate"]', "We couldn't confirm that the session started. You can try again."],
  ['members: remove', () => mountMembers(), 'form[action="?/remove"]', "We couldn't confirm that the member was removed. You can try again."],
  ['members: invite', () => mountMembers(), 'form[action="?/invite"]', "We couldn't confirm that the invite link was created. Check whether an invite link is shown above this form before you try again"],
  ['members: leave', () => mountMembers(), 'form[action="?/leave"]', "We couldn't confirm that you left the organization. You can try again."],
  ['integrations: github app', () => mountIntegrations(true), 'form[action="?/updateGithubApp"]', "We couldn't confirm that the GitHub app credentials were saved. You can try again.", openGithubPanel],
  ['integrations: link github', () => mountIntegrations(false), 'form[action="?/linkGithub"]', "We couldn't confirm that the GitHub installation was linked. You can try again.", openGithubPanel],
  ['integrations: unlink github', () => mountIntegrations(true), 'form[action="?/unlinkGithub"]', "We couldn't confirm that the GitHub installation was unlinked. You can try again."],
  ['integrations: connect exchange', () => mountIntegrations(true), 'form[action="?/connectExchange"]', "We couldn't confirm that the connection was created. Check the connections on this page before you try again", openExchangeSetup],
  ['integrations: test exchange', () => mountIntegrations(true), 'form[action="?/testExchangeConnection"]', "We couldn't confirm that the connection test ran. You can try again."],
  ['integrations: delete exchange', () => mountIntegrations(true), 'form[action="?/deleteExchangeConnection"]', "We couldn't confirm that the connection was deleted. You can try again."],
];

describe('an org settings form whose POST fails at the network layer', () => {
  for (const [name, mount, selector, copy, before] of cases) {
    it(`${name}: shows the unknown-outcome copy, not the transport text, and can submit again`, async () => {
      if (['members: leave', 'integrations: unlink github', 'integrations: delete exchange'].includes(name)) {
        vi.spyOn(window, 'confirm').mockReturnValue(true);
      }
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
