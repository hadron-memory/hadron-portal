/**
 * portal#2859 — the components that read one withheld field each: the add-member control (availableMemberRoles),
 * the memories list (attachedMemories) and the org Apps table (the settings columns).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import AppMembersPanel from './AppMembersPanel.svelte';
import AppMemories from './AppMemories.svelte';
import { addAppMemberSchema, ensureAppMemberSchema, removeAppMemberSchema, attachAppMemorySchema, detachAppMemorySchema, createOwnAppMemorySchema } from './schema';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  vi.restoreAllMocks();
});

const agent = { id: 'ag1', urn: 'hrn:agent:acme.com:one', name: 'One', installationPolicy: { memberRoles: ['legacy'], maxMembers: 'unlimited' } };

async function mountMembers(roles: string[] | null) {
  const m = mountComponent(AppMembersPanel as never, reactiveProps({
    app: { id: 'a1', name: 'Digest', urn: 'hrn:app:acme.com:digest', organizationId: null, agentId: 'ag1', agent, agents: [agent], availableMemberRoles: roles },
    members: [{ appId: 'a1', userId: 'u1', role: 'member', user: { id: 'u1', handle: 'ada', githubUsername: 'ada', name: 'Ada', avatarUrl: null, email: null }, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: null }],
    membersError: false, membersWithheld: false,
    addMemberForm: await superValidate(zod4(addAppMemberSchema), { errors: false }),
    ensureMemberForm: await superValidate(zod4(ensureAppMemberSchema), { errors: false, id: 'ensure-member' }),
    removeMemberForm: await superValidate(zod4(removeAppMemberSchema), { errors: false }),
    form: null,
  }) as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await tick(2);
  return m.target;
}
const addButton = (target: Element) => [...target.querySelectorAll('button')].find((b) => !b.form && b.textContent?.trim() === 'Add member');

describe('the add-member control (availableMemberRoles)', () => {
  it('is not offered when the roles are withheld, and no empty role list stands in for them', async () => {
    const target = await mountMembers(null);
    expect(addButton(target)).toBeUndefined();
    expect(target.querySelector('#member-role')).toBeNull();
    expect(target.querySelector('select[data-user-id]')).toBeNull();
  });
  it('is offered when the roles are known (the owner view)', async () => {
    const target = await mountMembers(['owner', 'member']);
    expect(addButton(target)).toBeTruthy();
  });
});

async function mountMemories(over: Record<string, unknown>) {
  const m = mountComponent(AppMemories as never, reactiveProps({
    memories: [], appId: 'a1', agentId: null, hasAgent: false, canCreate: false,
    attachForm: await superValidate(zod4(attachAppMemorySchema), { errors: false }),
    detachForm: await superValidate(zod4(detachAppMemorySchema), { errors: false }),
    ownForm: await superValidate(zod4(createOwnAppMemorySchema), { errors: false }),
    ownClasses: null, result: null, ...over,
  }) as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await tick(2);
  return m.target;
}

describe('the memories list (attachedMemories)', () => {
  it('says the attached memories are not shown, not that there are none', async () => {
    const target = await mountMemories({ attachedWithheld: true });
    expect(target.querySelector('[data-testid="app-memory-attached-withheld"]')?.textContent).toMatch(/Attached memories are not shown to you/);
  });
  it('says nothing about it when they are known', async () => {
    const target = await mountMemories({});
    expect(target.querySelector('[data-testid="app-memory-attached-withheld"]')).toBeNull();
    expect(target.querySelector('[data-testid="app-memory-attached-failed"]')).toBeNull();
  });
  it('says the list may be incomplete when the linked-memory read failed', async () => {
    const target = await mountMemories({ attachedFailed: true });
    expect(target.querySelector('[data-testid="app-memory-attached-failed"]')?.textContent).toMatch(/may be incomplete/);
    expect(target.querySelector('[data-testid="app-memory-attached-withheld"]')).toBeNull();
  });
  // portal#2973 (portal#2977 QA F2): a withheld answer is not a failed read, whatever the two flags say together.
  it('shows only the withheld line when both flags arrive together', async () => {
    const target = await mountMemories({ attachedWithheld: true, attachedFailed: true });
    expect(target.querySelector('[data-testid="app-memory-attached-withheld"]')).not.toBeNull();
    expect(target.querySelector('[data-testid="app-memory-attached-failed"]')).toBeNull();
  });
});
