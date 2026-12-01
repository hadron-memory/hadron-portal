/**
 * portal#2751 slice 12: the register panel names an `onError` on its add, edit and remove forms. A POST that
 * never got an answer shows that form's own unknown-outcome copy, never the transport text, and the form
 * submits again. Adding an attendance is a create (the person checks the register first).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { submitEnhanced, submitEnhancedWithResult, resetKitAppliedResults } from '$lib/test/stubs/app-forms';
import { rowMenuItems } from '$lib/test/rowMenu';
import { addAttendanceSchema, editAttendanceSchema, removeAttendanceSchema } from '$lib/register/schema';
import RegisterPanel from './RegisterPanel.svelte';

let mounted: Mounted<Record<string, unknown>> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  document.body.replaceChildren();
  resetKitAppliedResults();
});

const networkFailure = () => ({ type: 'error', status: 500, error: new TypeError('Failed to fetch') }) as never;
const MEM = { id: 'mem-org', urn: 'hrn:mem:acme.com:shared', name: 'Acme shared' };
const row = {
  id: 're-1', ownerType: 'ORGANIZATION', ownerId: 'org-1', appId: null, organizationId: 'org-1', channelId: 'ch-1',
  channel: { id: 'ch-1', name: 'All hands', loc: 'chats:all-hands', chatRootUrn: 'hrn:node:acme.com:shared:chats:all-hands' },
  attendeeWorkerId: null, attendeeAgentId: null, attendeeUrn: null, role: 'BOTH', mentionOnly: false, installDefault: false,
  description: null, createdAt: '',
};

async function open() {
  mounted = mountComponent(RegisterPanel as never, {
    rows: [row], ownerType: 'ORGANIZATION', ownerId: 'org-1', canManage: true,
    channels: [{ id: 'ch-1', name: 'All hands', description: null, kind: 'CHAT', loc: 'chats:all-hands', chatRootUrn: 'hrn:node:acme.com:shared:chats:all-hands', chatRootNodeId: 'root-1', lastSeq: 3, lastMessageAt: null, createdAt: '', memoryId: 'mem-org', memory: MEM }],
    attendees: [], listKey: 'test-register', actionData: null,
    addForm: await superValidate(zod4(addAttendanceSchema), { errors: false }),
    editForm: await superValidate(zod4(editAttendanceSchema), { errors: false }),
    removeForm: await superValidate(zod4(removeAttendanceSchema), { errors: false }),
  } as never) as Mounted<Record<string, unknown>>;
  await tick(5);
  return mounted.target;
}

async function failAndRetry(form: HTMLFormElement, copy: string) {
  const thrown: unknown[] = [];
  await submitEnhancedWithResult(form, networkFailure()).catch((e) => thrown.push(e));
  await tick(3);
  expect(thrown).toEqual([]);
  expect(document.body.textContent).toContain(copy);
  expect(document.body.textContent).not.toContain('Failed to fetch');
  expect((await submitEnhanced(form)).cancelled).toBe(false);
}

describe('a register form whose POST fails at the network layer', () => {
  it('add: a create, so it says to check the register first', async () => {
    const root = await open();
    await failAndRetry(root.querySelector<HTMLFormElement>('form[action="?/addAttendance"]')!, "We couldn't confirm that the attendance was created. Check the register before you try again");
  });

  it('edit: a change that is safe to repeat', async () => {
    const root = await open();
    rowMenuItems(root, 'Edit')[0].click();
    await tick(3);
    await failAndRetry(root.querySelector<HTMLFormElement>('form[action="?/editAttendance"]')!, "We couldn't confirm that the attendance was saved. You can try again.");
  });

  it('remove: a change that is safe to repeat', async () => {
    const root = await open();
    rowMenuItems(root, 'Remove')[0].click();
    await tick(3);
    await failAndRetry(root.querySelector<HTMLFormElement>('form[action="?/removeAttendance"]')!, "We couldn't confirm that the attendance was removed. You can try again.");
  });
});
