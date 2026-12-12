/**
 * portal#2751 slice 11: the Agent page's forms and the roles editor name an `onError`. A POST that never got an
 * answer must show that form's own unknown-outcome copy, never the transport text, and the form must submit again.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { submitEnhanced, submitEnhancedWithResult, resetKitAppliedResults } from '$lib/test/stubs/app-forms';
import Page from './+page.svelte';
import AgentMemberRolesEditor from './AgentMemberRolesEditor.svelte';
import { pageData } from './page-fixture';
import { addAgentMemorySchema, removeAgentMemorySchema, updateAgentMemoryRoleSchema, updateAgentMemberRolesSchema } from './schema';
import { memberRolesFormId } from './member-roles-form-id';

let mounted: Mounted<Record<string, unknown>> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  document.body.replaceChildren();
  resetKitAppliedResults();
  vi.unstubAllGlobals();
});

const networkFailure = () => ({ type: 'error', status: 500, error: new TypeError('Failed to fetch') }) as never;

async function openPage(tab: string, afterOpen?: () => void) {
  // portal#3063: the "Add memory" pool is read from the memory-pool endpoint when the Memories tab opens.
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ orgs: [{ name: 'Acme', memories: [{ id: 'm-1', name: 'Free', urn: 'hrn:mem:acme.com:free', class: 'user' }], subscriptions: [] }] })));
  const base = await pageData('a', { mentionOnly: false }, { organizationId: 'o-1', memoryItems: [{ role: 'read', memory: { id: 'm-2', name: 'Attached', urn: 'hrn:mem:acme.com:attached' } }] }, { kind: 'ok', value: false });
  const data = {
    ...base,
    canManageAgent: true,
    addMemoryForm: await superValidate({ memoryId: 'm-1' }, zod4(addAgentMemorySchema), { errors: false }),
    updateMemoryRoleForm: await superValidate({ memoryId: 'm-2', role: 'read' }, zod4(updateAgentMemoryRoleSchema), { errors: false }),
    removeMemoryForm: await superValidate({ memoryId: 'm-2' }, zod4(removeAgentMemorySchema), { errors: false }),
  };
  mounted = mountComponent(Page as never, { data, form: null } as never) as Mounted<Record<string, unknown>>;
  await tick(3);
  [...mounted.target.querySelectorAll('button')].find((b) => b.textContent?.trim().toLowerCase() === tab)?.click();
  flushSync();
  await tick(3);
  // The pool arrives over fetch, so the add form is not there on the first tick.
  if (tab === 'memories') await vi.waitFor(() => expect(document.querySelector('form[action="?/addMemory"]')).not.toBeNull());
  afterOpen?.();
  flushSync();
  await tick(3);
}
const click = (label: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!.click();

const pageCases: ReadonlyArray<readonly [string, string, () => void, string, string]> = [
  ['settings: save', 'settings', () => click('Edit'), 'form[action="?/update"]', "We couldn't confirm that the agent settings were saved. You can try again."],
  ['settings: register default', 'settings', () => {}, 'form[action="?/updateRegisterDefaults"]', "We couldn't confirm that the register default was saved. You can try again."],
  ['settings: reset context', 'settings', () => {}, 'form[action="?/updateResetContext"]', "We couldn't confirm that the context reset setting was saved. You can try again."],
  ['settings: delete', 'settings', () => click('Delete agent'), 'form[action="?/delete"]', "We couldn't confirm that the agent was deleted. You can try again."],
  ['memories: add', 'memories', () => {}, 'form[action="?/addMemory"]', "We couldn't confirm that the memory was added. You can try again."],
  ['memories: change role', 'memories', () => {}, 'form[action="?/updateMemoryRole"]', "We couldn't confirm that the memory's access was changed. You can try again."],
  ['memories: remove', 'memories', () => {}, 'form[action="?/removeMemory"]', "We couldn't confirm that the memory was removed. You can try again."],
];

async function failThenCheck(selector: string, copy: string) {
  const form = document.querySelector<HTMLFormElement>(selector)!;
  expect(form, selector).not.toBeNull();
  const thrown: unknown[] = [];
  await submitEnhancedWithResult(form, networkFailure()).catch((e) => thrown.push(e));
  await tick(3);
  expect(thrown).toEqual([]);
  expect(document.body.textContent).toContain(copy);
  expect(document.body.textContent).not.toContain('Failed to fetch');
  expect((await submitEnhanced(form)).cancelled).toBe(false);
}

describe('an Agent page form whose POST fails at the network layer', () => {
  for (const [name, tab, open, selector, copy] of pageCases) {
    it(`${name}: shows the unknown-outcome copy, not the transport text, and can submit again`, async () => {
      await openPage(tab, open);
      await failThenCheck(selector, copy);
    });
  }
});

describe('the member roles editor', () => {
  it('shows the unknown-outcome copy, not the transport text, and can submit again', async () => {
    const initial = await superValidate({ roles: ['admin'] }, zod4(updateAgentMemberRolesSchema), { id: memberRolesFormId('a'), errors: false });
    mounted = mountComponent(AgentMemberRolesEditor as never, { canManage: true, roles: ['admin'], initial } as never) as Mounted<Record<string, unknown>>;
    await tick(3);
    await failThenCheck('form[action="?/updateMemberRoles"]', "We couldn't confirm that the roles were saved. You can try again.");
  });
});
