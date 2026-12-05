import { afterEach, expect, it } from 'vitest';
import { superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { emptyRegions, regionHolding } from '$lib/test/liveRegionPin';
import { beginEnhanced, submitEnhanced, submitEnhancedWithResult, resetKitAppliedResults } from '$lib/test/stubs/app-forms';
import Page from './+page.svelte';
import { installAgentSchema, installExistingAppSchema } from './schema';

// portal#2744 items 1 and 5 on the install page.
let mounted: Mounted<Record<string, unknown>> | null = null;
afterEach(() => { mounted?.unmount(); mounted = null; resetKitAppliedResults(); });
const report = { written: [{ requestNodeId: 'node-w', grantId: 'grant-w' }], alreadyPending: [], skipped: [{ requestNodeId: 'node-s', reason: 'NOT_ALLOWED' }] };
const button = (root: HTMLElement, label: string) => [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === label)!;
async function open() {
  const data = {
    org: { id: 'org-1', name: 'Acme', urn: 'hrn:org:acme.com' },
    agent: { id: 'agent-1', name: 'Helper', urn: 'hrn:agent:acme.com:helper' },
    existingApps: [{ id: 'app-1', name: 'Team app', urn: 'hrn:app:acme.com:team' }, { id: 'app-2', name: 'Other app', urn: 'hrn:app:acme.com:other' }],
    existingAppsFailed: false,
    formSeeds: { installForm: await superValidate({ name: 'Helper', urn: 'helper', appType: 'WORKSTATION' }, zod4(installAgentSchema), { errors: false }), existingAppForm: await superValidate({ appId: '' }, zod4(installExistingAppSchema), { id: 'installExistingApp', errors: false }) },
  };
  const props = reactiveProps<Record<string, unknown>>({ data, form: null });
  mounted = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  await tick();
  const root = mounted.target;
  button(root, 'Existing app').click(); await tick();
  return { root, data };
}
async function pick(root: HTMLElement, name: string) {
  const choose = button(root, 'Choose an App') ?? button(root, 'Change App');
  choose.click(); await tick();
  const row = [...root.querySelectorAll('[role="dialog"] li, [role="dialog"] tr')].find((r) => r.textContent?.includes(name))!;
  [...row.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Select')!.click(); await tick();
}
const install = async (root: HTMLElement, data: { formSeeds: { existingAppForm: Record<string, unknown> } }, message: Record<string, unknown>) => {
  const form = root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!;
  await submitEnhancedWithResult(form, { type: 'success', status: 200, data: { form: { ...data.formSeeds.existingAppForm, data: { ...(data.formSeeds.existingAppForm.data as object), appId: 'app-1' }, message } } });
  await tick(3);
};

it('item 1: the report outcome is announced in a status region that was mounted empty', async () => {
  const { root, data } = await open();
  await pick(root, 'Team app');
  const before = emptyRegions(root);
  await install(root, data, { type: 'success', text: 'Agent installed.', grantAppId: 'app-1', grantRequests: report });
  const region = regionHolding(root, 'pending signature');
  expect(before).toContain(region);
  expect(region.textContent).toMatch(/1 .*written/i);
});

it('item 5: choosing another App retires the report made for the first', async () => {
  const { root, data } = await open();
  await pick(root, 'Team app');
  await install(root, data, { type: 'success', text: 'Agent installed.', grantAppId: 'app-1', grantRequests: report });
  expect(root.textContent).toContain('node-w');
  await pick(root, 'Other app');
  expect(root.textContent).not.toContain('node-w');
  await pick(root, 'Team app');
  expect(root.textContent).not.toContain('node-w');
});

it('item 5: starting a later install retires the previous report', async () => {
  const { root, data } = await open();
  await pick(root, 'Team app');
  await install(root, data, { type: 'success', text: 'Agent installed.', grantAppId: 'app-1', grantRequests: report });
  expect(root.textContent).toContain('node-w');
  const form = root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!;
  await submitEnhanced(form);
  await tick(2);
  expect(root.textContent).not.toContain('node-w');
});

it('item 5: a result that arrives after the App was changed is not shown against the new App', async () => {
  const { root, data } = await open();
  await pick(root, 'Team app');
  const form = root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!;
  const deliver = await beginEnhanced(form);
  await pick(root, 'Other app');
  await deliver({ type: 'success', status: 200, data: { form: { ...data.formSeeds.existingAppForm, message: { type: 'success', text: 'Agent installed.', grantAppId: 'app-1', grantRequests: report } } } });
  await tick(3);
  expect(root.textContent).not.toContain('node-w');
});

it('item 6: two installs in a row each show their own report, the second replacing the first', async () => {
  const { root, data } = await open();
  await pick(root, 'Team app');
  await install(root, data, { type: 'success', text: 'Agent installed.', grantAppId: 'app-1', grantRequests: report });
  expect(root.textContent).toContain('node-w');
  const second = { written: [], alreadyPending: [{ requestNodeId: 'node-second', grantId: 'grant-second' }], skipped: [] };
  await install(root, data, { type: 'success', text: 'Agent installed.', grantAppId: 'app-1', grantRequests: second });
  expect(root.textContent).toContain('node-second');
  expect(root.textContent).not.toContain('node-w');
});

it('item 5: switching to New app retires an existing-App report, and back again does not revive it', async () => {
  const { root, data } = await open();
  await pick(root, 'Team app');
  await install(root, data, { type: 'success', text: 'Agent installed.', grantAppId: 'app-1', grantRequests: report });
  expect(root.textContent).toContain('node-w');
  button(root, 'New app').click(); await tick();
  expect(root.textContent).not.toContain('node-w');
  button(root, 'Existing app').click(); await tick();
  expect(root.textContent).not.toContain('node-w');
});

it('item 5: installing into a new App retires an existing-App report', async () => {
  const { root, data } = await open();
  await pick(root, 'Team app');
  await install(root, data, { type: 'success', text: 'Agent installed.', grantAppId: 'app-1', grantRequests: report });
  expect(root.textContent).toContain('node-w');
  const newForm = [...root.querySelectorAll<HTMLFormElement>('form')].find((f) => !f.action.includes('installExisting') && f.querySelector('[name="name"]'))!;
  await submitEnhanced(newForm);
  await tick(2);
  expect(root.textContent).not.toContain('node-w');
});
