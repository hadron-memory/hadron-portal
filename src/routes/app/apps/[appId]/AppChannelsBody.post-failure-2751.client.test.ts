/**
 * portal#2751 slice 15: the Channels body's create, rename and delete forms each name the shared `onError`. A POST
 * that gets no answer shows that form's own unknown-outcome copy (a create sends the person to the list first; a
 * rename or delete may be repeated), never the transport text, and leaves the form able to submit again.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { beginEnhanced, lastRequestSignal, submitEnhanced, submitEnhancedWithResult } from '$lib/test/stubs/app-forms';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { rowMenuItems } from '$lib/test/rowMenu';
import Page from '$lib/test/ChannelsBodyHarness.svelte';
import { addAttendanceSchema, createChannelSchema, deleteChannelSchema, editAttendanceSchema, removeAttendanceSchema, renameChannelSchema } from './channels-schema';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
});

const networkFailure = () => ({ type: 'error', status: 500, error: new TypeError('Failed to fetch') }) as never;
const SHARED = { id: 'mem-shared', urn: 'hrn:mem:acme.com:team-shared', name: 'Team — shared chats' };
const channel = {
  id: 'ch-team', name: 'Team chat', description: null, kind: 'CHAT', loc: 'chats:team',
  chatRootUrn: 'hrn:node:acme.com:team-shared:chats:team', chatRootNodeId: 'root-1',
  lastSeq: 12, lastMessageAt: null, createdAt: '2026-09-01T00:00:00Z', memoryId: 'mem-shared', memory: SHARED,
};

async function mountPage(actionData: unknown = null) {
  const data = {
    appRows: [], orgRows: [], attendees: [], canManageRegister: true, registerLoadFailed: false,
    addAttendanceForm: await superValidate(zod4(addAttendanceSchema), { errors: false }),
    editAttendanceForm: await superValidate(zod4(editAttendanceSchema), { errors: false }),
    removeAttendanceForm: await superValidate(zod4(removeAttendanceSchema), { errors: false }),
    app: { id: 'app-1', name: 'Team', urn: 'hrn:app:acme.com:team', organizationId: 'org-1', defaultChannel: { id: 'ch-other' }, sharedMemory: SHARED },
    channels: [channel, { ...channel, id: 'ch-x', name: 'Other', loc: 'chats:x', chatRootUrn: 'hrn:node:acme.com:team-shared:chats:x' }], total: 2, defaultChannelId: 'ch-other', canWrite: { 'mem-shared': true },
    createForm: await superValidate(zod4(createChannelSchema), { errors: false }),
    renameForm: await superValidate(zod4(renameChannelSchema), { errors: false }),
    deleteForm: await superValidate(zod4(deleteChannelSchema), { errors: false }),
  };
  const m = mountComponent(Page as never, reactiveProps<Record<string, unknown>>({ data, form: actionData }) as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await tick(3);
  return m.target;
}

describe('a Channels POST that fails at the network layer', () => {
  it.each([
    ['create', '?/createChannel', /check this App.s Channels before you try again/i],
    ['rename', '?/renameChannel', /couldn.t confirm that the Channel was renamed/i],
    ['delete', '?/deleteChannel', /couldn.t confirm that the Channel was deleted/i],
  ] as const)('%s: shows its own unknown-outcome copy, not the transport text, and can submit again', async (name, action, copy) => {
    const target = await mountPage();
    // The rename and delete forms take their row from the control that opens them.
    if (name === 'rename') rowMenuItems(target, 'Rename')[0]?.click();
    if (name === 'delete') rowMenuItems(target, 'Delete')[0]?.click();
    await tick(3);
    const form = target.querySelector<HTMLFormElement>(`form[action$="${action}"]`);
    expect(form, `form ${action} is in the page`).not.toBeNull();
    const thrown: unknown[] = [];
    await submitEnhancedWithResult(form!, networkFailure()).catch((e) => thrown.push(e));
    await tick(3);
    expect(thrown).toEqual([]);
    expect(target.textContent).toMatch(copy);
    expect(target.textContent).not.toContain('Failed to fetch');
    expect((await submitEnhanced(form!)).cancelled).toBe(false);
  });
});

describe('an answer that arrives after the dialog moved to another Channel', () => {
  it.each([
    ['rename', '?/renameChannel', 'Rename'],
    ['delete', '?/deleteChannel', 'Delete'],
  ] as const)('%s: A\u2019s unknown-outcome copy never lands in B\u2019s dialog, nor in A\u2019s reopened one', async (_n, action, item) => {
    const target = await mountPage();
    const refOf = () => target.querySelector<HTMLInputElement>(`form[action$="${action}"] input[name=ref]`)?.value;
    rowMenuItems(target, item)[0]?.click();
    await tick(3);
    const deliver = await beginEnhanced(target.querySelector<HTMLFormElement>(`form[action$="${action}"]`)!);
    // A's own menu no longer offers the item, so the last one offered is B's.
    rowMenuItems(target, item).at(-1)?.click();
    await tick(3);
    expect(refOf(), 'the dialog moved to B').toBe('ch-x');
    // Back to A: its menu offers the item again now that B holds the dialog.
    rowMenuItems(target, item)[0]?.click();
    await tick(3);
    expect(refOf(), 'the dialog is A again').toBe('ch-team');
    await deliver(networkFailure());
    await tick(3);
    expect(target.textContent).not.toMatch(/couldn.t confirm/i);
  });

  it.each([
    ['rename', '?/renameChannel', 'Rename'],
    ['delete', '?/deleteChannel', 'Delete'],
  ] as const)('%s: two overlapping requests (A timed out, B sent) keep A\u2019s late failure off B\u2019s dialog', async (_n, action, item) => {
    const target = await mountPage();
    const formOf = () => target.querySelector<HTMLFormElement>(`form[action$="${action}"]`)!;
    rowMenuItems(target, item)[0]?.click();
    await tick(3);
    const formA = formOf();
    const deliverA = await beginEnhanced(formA);
    rowMenuItems(target, item).at(-1)?.click();
    await tick(3);
    expect(lastRequestSignal(formA).aborted, 'moving on ends A\u2019s request').toBe(true);
    // An aborted fetch answers at once, before the person can send B: that answer is A's, and is dropped.
    await deliverA(networkFailure());
    await tick(3);
    expect(target.textContent).not.toMatch(/couldn.t confirm/i);
    const deliverB = await beginEnhanced(formOf());
    await tick(3);
    expect(target.textContent).not.toMatch(/couldn.t confirm/i);
    // B's own failure still shows on B.
    await deliverB(networkFailure());
    await tick(3);
    expect(target.textContent).toMatch(/couldn.t confirm/i);
  });

  it('the copy still shows when the dialog has not moved', async () => {
    const target = await mountPage();
    rowMenuItems(target, 'Rename')[0]?.click();
    await tick(3);
    const deliver = await beginEnhanced(target.querySelector<HTMLFormElement>('form[action$="?/renameChannel"]')!);
    await deliver(networkFailure());
    await tick(3);
    expect(target.textContent).toMatch(/couldn.t confirm that the Channel was renamed/i);
  });
});

describe('a Channel create whose earlier answer was a refusal', () => {
  it('shows the unknown-outcome copy for the new attempt, not the old refusal', async () => {
    const failed = await superValidate({ _kind: 'createChannel', name: 'Taken' }, zod4(createChannelSchema));
    failed.message = { type: 'error', text: 'That name is refused.' };
    const target = await mountPage({ form: failed });
    expect(target.textContent).toContain('That name is refused.');
    const form = target.querySelector<HTMLFormElement>('form[action$="?/createChannel"]')!;
    await submitEnhancedWithResult(form, networkFailure());
    await tick(3);
    expect(target.textContent).toMatch(/check this App.s Channels before you try again/i);
    expect(target.textContent).not.toContain('That name is refused.');
  });
});
