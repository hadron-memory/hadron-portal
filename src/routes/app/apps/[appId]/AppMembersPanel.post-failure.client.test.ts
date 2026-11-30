/**
 * portal#2751 (BLIND P2 on #2759): the add, ensure and remove forms of the App members panel each name an
 * `onError`. A POST that never got an answer must show that form's own unknown-outcome copy (a create sends the
 * person to the member list first; a change may be repeated), never the transport text, and must leave the form
 * able to submit again.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { submitEnhanced, submitEnhancedWithResult, resetKitAppliedResults } from '$lib/test/stubs/app-forms';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import AppMembersPanel from './AppMembersPanel.svelte';
import { addAppMemberSchema, ensureAppMemberSchema, removeAppMemberSchema } from './schema';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  resetKitAppliedResults();
});

const member = {
  appId: 'a1', userId: 'u1', role: 'owner',
  user: { id: 'u1', handle: 'ada', githubUsername: 'ada', name: 'Ada', avatarUrl: null, email: null },
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: null,
};
const networkFailure = () => ({ type: 'error', status: 500, error: new TypeError('Failed to fetch') }) as never;

async function mountPanel() {
  const app = {
    id: 'a1', name: 'Digest', urn: 'hrn:app:acme.com:digest', organizationId: 'o1', agentId: 'ag1',
    agent: { id: 'ag1', urn: 'hrn:agent:acme.com:one', name: 'One', installationPolicy: { memberRoles: ['owner', 'member'], maxMembers: 'unlimited' } },
    agents: [], availableMemberRoles: ['owner', 'member'],
  };
  const m = mountComponent(AppMembersPanel as never, reactiveProps({
    app, members: [member, { ...member, userId: 'u2', role: 'member', user: { ...member.user, id: 'u2', handle: 'bo', name: 'Bo' } }],
    membersError: false, membersWithheld: false,
    addMemberForm: await superValidate(zod4(addAppMemberSchema), { errors: false }),
    ensureMemberForm: await superValidate(zod4(ensureAppMemberSchema), { errors: false, id: 'ensure-member' }),
    removeMemberForm: await superValidate(zod4(removeAppMemberSchema), { errors: false }),
    form: null,
  }) as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await tick(2);
  [...m.target.querySelectorAll('button')].find((b) => !b.form && b.textContent?.trim() === 'Add member')?.click();
  await tick(2);
  return m.target;
}

describe('a members-panel POST that fails at the network layer', () => {
  for (const [name, action, copy] of [
    ['add', '?/addMember', /before you try again/i],
    ['ensure', '?/ensureMember', /try again/i],
    ['remove', '?/removeMember', /try again/i],
  ] as const) {
    it(`${name}: shows its own unknown-outcome copy, not the transport text, and can submit again`, async () => {
      const target = await mountPanel();
      const form = target.querySelector<HTMLFormElement>(`form[action="${action}"]`)!;
      expect(form).not.toBeNull();
      // The remove form takes its user from the button press that precedes a submit.
      if (name === 'remove') form.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
      // The ensure form takes its user and role from the select's change, which then submits.
      if (name === 'ensure') form.querySelector('select')!.dispatchEvent(new Event('change', { bubbles: true }));
      await tick(2);
      const thrown: unknown[] = [];
      await submitEnhancedWithResult(form, networkFailure()).catch((e) => thrown.push(e));
      await tick(3);
      expect(thrown).toEqual([]);
      expect(target.textContent).toMatch(/confirm/i);
      expect(target.textContent).toMatch(copy);
      expect(target.textContent).not.toContain('Failed to fetch');
      expect((await submitEnhanced(form)).cancelled).toBe(false);
    });
  }
});
