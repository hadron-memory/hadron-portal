import { afterEach, describe, expect, it, vi } from 'vitest';
import { superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { page, resetStubPage } from '$lib/test/stubs/app-stores';
import { emptyRegions, regionHolding } from '$lib/test/liveRegionPin';
import { submitEnhancedWithResult, submitEnhancedWithRawResult, submitEnhancedDeferred, resetKitAppliedResults, kitAppliedResults } from '$lib/test/stubs/app-forms';
import { navigationCalls, resetNavigationCalls } from '$lib/test/stubs/app-navigation';
import Page from './+page.svelte';
import pageSource from './+page.svelte?raw';
import { installAgentSchema, installExistingAppSchema } from './schema';
let props: Record<string, unknown>;
let mounted: Mounted<Record<string, unknown>> | null = null;
afterEach(() => { mounted?.unmount(); mounted = null; resetNavigationCalls(); resetKitAppliedResults(); vi.useRealTimers(); });
const find = (root: HTMLElement, label: string) => [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === label)!;
async function open(failed = false) {
  const data = {
    org: { id: 'org-1', name: 'Acme', urn: 'hrn:org:acme.com' },
    agent: { id: 'agent-1', name: 'Helper', urn: 'hrn:agent:acme.com:helper' },
    existingApps: failed ? [] : [{ id: 'app-1', name: 'Team app', urn: 'hrn:app:acme.com:team' }, { id: 'app-2', name: 'Other app', urn: 'hrn:app:acme.com:other' }],
    existingAppsFailed: failed,
    formSeeds: { installForm: await superValidate({ name: 'Helper', urn: 'helper', appType: 'WORKSTATION' }, zod4(installAgentSchema), { errors: false }), existingAppForm: await superValidate({ appId: '' }, zod4(installExistingAppSchema), { id: 'installExistingApp', errors: false }) },
  };
  props = reactiveProps<Record<string, unknown>>({ data, form: null });
  mounted = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  await tick(); return mounted.target;
}
describe('#1003 existing App selection', () => {
  it('selects an App with its URN and posts its id to the separate action', async () => {
    const root = await open();
    expect(root.querySelector('[role="group"][aria-label="Install destination"]')).not.toBeNull();
    find(root, 'Existing app').click(); await tick();
    find(root, 'Choose an App').click(); await tick();
    expect(root.querySelector('[role="dialog"]')).not.toBeNull();
    expect(root.querySelector('[role="dialog"]')?.textContent).toContain('Team app');
    find(root, 'Select').click(); await tick();
    const form = root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!;
    expect(form.querySelector<HTMLInputElement>('input[name="appId"]')?.value).toBe('app-1');
    expect(form.querySelector('[title="hrn:app:acme.com:team"]')).not.toBeNull();
    expect(form.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(false);
    expect(root.querySelector('[role="dialog"]')).toBeNull();
    find(root, 'New app').click(); await tick();
    find(root, 'Existing app').click(); await tick();
    expect(form.querySelector<HTMLInputElement>('input[name="appId"]')?.value).toBe('app-1');
  });
  it('a failed roster explains the failure and disables submission', async () => {
    const root = await open(true);
    find(root, 'Existing app').click(); await tick();
    const form = root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!;
    expect(form.textContent).toContain('Apps could not be loaded');
    expect(form.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true);
    expect(find(form, 'Choose an App')).toBeUndefined();
  });
  it('drops the selected destination when navigating to a different agent', async () => {
    const root = await open();
    find(root, 'Existing app').click(); await tick();
    find(root, 'Choose an App').click(); await tick();
    find(root, 'Select').click(); await tick();
    const oldData = props.data as Record<string, unknown>;
    props.data = { ...oldData, agent: { id: 'agent-2', name: 'Other', urn: 'hrn:agent:acme.com:other' } };
    for (let i = 0; i < 3; i++) await tick();
    expect(root.querySelector<HTMLInputElement>('form[action="?/installExisting"] input[name="appId"]')?.value).toBe('');
    expect(find(root, 'New app').getAttribute('aria-pressed')).toBe('true');
  });

});

// portal#2379 (slice of portal#2344): the existing-App install message lands in a region that was already
// mounted and empty, a status on success and an alert on refusal.
describe('install message live region', () => {
  it.each([
    ['success', 'status', 'Installed.'],
    ['error', 'alert', 'Could not install into that App.'],
  ] as const)('a %s result lands in the %s region that was already mounted and empty', async (type, role, text) => {
    const root = await open();
    find(root, 'Existing app').click(); await tick();
    const form = root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!;
    const before = emptyRegions(form);
    expect(before.map((r) => r.getAttribute('role'))).toEqual(expect.arrayContaining(['status', 'alert']));
    const posted = { ...(props.data as { formSeeds: { existingAppForm: Record<string, unknown> } }).formSeeds.existingAppForm, message: { type, text } };
    try {
      await submitEnhancedWithResult(form, { type: type === 'success' ? 'success' : 'failure', status: type === 'success' ? 200 : 400, data: { form: posted } });
      await tick(3);
      const region = regionHolding(form, text);
      expect(before).toContain(region);
      expect(region.getAttribute('role')).toBe(role);
    } finally { resetKitAppliedResults(); }
  });
});

  it('announces an unavailable report after a successful install', async () => {
    const root = await open();
    find(root, 'Existing app').click(); await tick();
    const form = root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!;
    const posted = { ...(props.data as { formSeeds: { existingAppForm: Record<string, unknown> } }).formSeeds.existingAppForm, message: { type: 'success', text: 'Agent installed.', grantAppId: 'app-1' } };
    try {
      await submitEnhancedWithResult(form, { type: 'success', status: 200, data: { form: posted } });
      await tick(3);
      expect(root.textContent).toContain('The agent was installed, but its grant request report is unavailable.');
      expect(root.querySelector('a[href="/app/apps/app-1/grants"]')).not.toBeNull();
    } finally { resetKitAppliedResults(); }
  });

it('announces an install report after the enhanced response', async () => {
  const root = await open();
  find(root, 'Existing app').click(); await tick();
  const form = root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!;
  const idleRegions = [...root.querySelectorAll('[role="status"]')];
  expect(idleRegions.every(r => !r.textContent?.includes('No grant requests were reported.'))).toBe(true);
  const posted = { ...(props.data as { formSeeds: { existingAppForm: Record<string, unknown> } }).formSeeds.existingAppForm, message: { type: 'success', text: 'Agent installed.', grantAppId: 'app-1', grantRequests: { written: [], alreadyPending: [], skipped: [] } } };
  try {
    await submitEnhancedWithResult(form, { type: 'success', status: 200, data: { form: posted } }); await tick(3);
    const announced = [...root.querySelectorAll('[role="status"]')].find(r => r.textContent?.includes('No grant requests were reported.'));
    expect(announced).toBeDefined();
    expect(idleRegions).toContain(announced);
  } finally { resetKitAppliedResults(); }
});

it('clears a report when the selected destination changes', async () => {
  const root = await open();
  find(root, 'Existing app').click(); await tick();
  find(root, 'Choose an App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Team app"]')!.click(); await tick();
  const form = root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!;
  const posted = { ...(props.data as { formSeeds: { existingAppForm: Record<string, unknown> } }).formSeeds.existingAppForm, data: { _kind: 'installExistingApp', appId: 'app-1' }, message: { type: 'success', text: 'Agent installed.', grantAppId: 'app-1', grantRequests: { written: [], alreadyPending: [], skipped: [] } } };
  try {
    await submitEnhancedWithResult(form, { type: 'success', status: 200, data: { form: posted } }); await tick(3);
    expect(root.textContent).toContain('No grant requests were reported.');
    find(root, 'Change App').click(); await tick();
    root.querySelector<HTMLButtonElement>('[aria-label="Select Other app"]')!.click(); await tick(3);
    expect(root.textContent).not.toContain('No grant requests were reported.');
  } finally { resetKitAppliedResults(); }
});

it('does not apply a delayed A result after destination A to B to A', async () => {
  const root = await open();
  find(root, 'Existing app').click(); await tick();
  find(root, 'Choose an App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Team app"]')!.click(); await tick();
  const form = root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!;
  const pending = await submitEnhancedDeferred(form);
  find(root, 'Change App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Other app"]')!.click(); await tick();
  find(root, 'Change App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Team app"]')!.click(); await tick();
  const posted = { ...(props.data as { formSeeds: { existingAppForm: Record<string, unknown> } }).formSeeds.existingAppForm, data: { _kind: 'installExistingApp', appId: 'app-1' }, message: { type: 'success', text: 'Agent installed.', grantAppId: 'app-1', grantRequests: { written: [{ requestNodeId: 'stale-request', grantId: 'g1' }], alreadyPending: [], skipped: [] } } };
  try { await pending.finish({ type: 'success', status: 200, data: { form: posted } }); await tick(3);
    expect(root.textContent).not.toContain('stale-request');
    expect(root.textContent).not.toContain('No grant requests were reported.');
  } finally { resetKitAppliedResults(); }
});

it('preserves B’s result when the previous destination A answers late', async () => {
  const root = await open(); find(root, 'Existing app').click(); await tick();
  find(root, 'Choose an App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Team app"]')!.click(); await tick(2);
  const firstForm = root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!;
  const first = await submitEnhancedDeferred(firstForm);
  find(root, 'Change App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Other app"]')!.click(); await tick(2);
  const secondForm = root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!;
  expect(secondForm).not.toBe(firstForm);
  const second = await submitEnhancedDeferred(secondForm);
  const base = (props.data as { formSeeds: { existingAppForm: Record<string, unknown> } }).formSeeds.existingAppForm;
  const answer = (appId: string, node: string) => ({ type: 'success' as const, status: 200, data: { form: { ...base, data: { _kind: 'installExistingApp', appId }, message: { type: 'success', text: 'Agent installed.', grantAppId: appId, grantRequests: { written: [{ requestNodeId: node, grantId: 'g1' }], alreadyPending: [], skipped: [] } } } } });
  try {
    await second.finish(answer('app-2', 'fresh-request')); await tick(3);
    expect(root.textContent).toContain('fresh-request');
    await first.finish(answer('app-1', 'stale-request')); await tick(3);
    expect(root.textContent).toContain('fresh-request');
    expect(root.textContent).not.toContain('stale-request');
  } finally { resetKitAppliedResults(); }
});

it('clears the previous report while a later install is pending', async () => {
  const root = await open(); find(root, 'Existing app').click(); await tick();
  find(root, 'Choose an App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Team app"]')!.click(); await tick();
  const form = root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!;
  const base = (props.data as { formSeeds: { existingAppForm: Record<string, unknown> } }).formSeeds.existingAppForm;
  const posted = { ...base, data: { _kind: 'installExistingApp', appId: 'app-1' }, message: { type: 'success', text: 'Agent installed.', grantAppId: 'app-1', grantRequests: { written: [], alreadyPending: [], skipped: [] } } };
  resetNavigationCalls();
  await submitEnhancedWithResult(form, { type: 'success', status: 200, data: { form: posted } }); await tick(3);
  expect(navigationCalls.filter((call) => call.fn === 'invalidateAll')).toHaveLength(0);
  expect(root.textContent).toContain('No grant requests were reported.');
  const next = await submitEnhancedDeferred(form); await tick(3);
  expect(root.textContent).not.toContain('No grant requests were reported.');
  await next.finish({ type: 'failure', status: 400, data: { form: { ...posted, message: { type: 'error', text: 'Could not install.' } } } });
});

it('reports a late successful install for its original destination without replacing the current report', async () => {
  const root = await open(); find(root, 'Existing app').click(); await tick();
  find(root, 'Choose an App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Team app"]')!.click(); await tick();
  const form = root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!;
  const statusesBefore = [...root.querySelectorAll('[role="status"]')];
  const pending = await submitEnhancedDeferred(form);
  find(root, 'Change App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Other app"]')!.click(); await tick();
  const base = (props.data as { formSeeds: { existingAppForm: Record<string, unknown> } }).formSeeds.existingAppForm;
  await pending.finish({ type: 'success', status: 200, data: { form: { ...base, data: { _kind: 'installExistingApp', appId: 'app-1' }, message: { type: 'success', text: 'Agent installed.', grantAppId: 'app-1', grantRequests: { written: [], alreadyPending: [], skipped: [] } } } } }); await tick(3);
  expect(root.textContent).toContain('Helper was installed in Team app');
  expect(statusesBefore).toContain(regionHolding(root, 'Helper was installed in Team app'));
  expect(root.querySelector('a[href="/app/apps/app-1/grants"]')).not.toBeNull();
  expect(root.textContent).not.toContain('No grant requests were reported.');
  find(root, 'Dismiss').click(); await tick();
  expect(root.textContent).not.toContain('Helper was installed in Team app');
});

it('keeps the current install disabled when an older install completes first', async () => {
  const root = await open(); find(root, 'Existing app').click(); await tick();
  find(root, 'Choose an App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Team app"]')!.click(); await tick();
  const first = await submitEnhancedDeferred(root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!);
  find(root, 'Change App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Other app"]')!.click(); await tick();
  const current = root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!;
  const second = await submitEnhancedDeferred(current); await tick();
  expect(current.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true);
  const base = (props.data as { formSeeds: { existingAppForm: Record<string, unknown> } }).formSeeds.existingAppForm;
  await first.finish({ type: 'failure', status: 400, data: { form: { ...base, message: { type: 'error', text: 'Not installed.' } } } }); await tick(3);
  expect(current.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true);
  expect(root.textContent).toContain('The install of Helper in Team app could not be confirmed.');
  await second.finish({ type: 'failure', status: 400, data: { form: { ...base, message: { type: 'error', text: 'Not installed.' } } } });
});


it('applies a current redirect once and reports a current transport error honestly', async () => {
  const root = await open(); find(root, 'Existing app').click(); await tick();
  find(root, 'Choose an App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Team app"]')!.click(); await tick();
  const form = root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!;
  resetKitAppliedResults();
  await submitEnhancedWithRawResult(form, { type: 'redirect', status: 303, location: '/app/apps/app-1' }); await tick(3);
  expect(kitAppliedResults).toHaveLength(1);
  expect(kitAppliedResults[0]).toMatchObject({ type: 'redirect', location: '/app/apps/app-1' });
  await submitEnhancedWithRawResult(form, { type: 'error', status: 500, error: new Error('transport') }); await tick(3);
  expect(root.textContent).toContain('The install could not be confirmed.');
  expect(form.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(false);
  resetKitAppliedResults();
});

it.each([
  { type: 'error', status: 500, error: new Error('transport') },
  { type: 'redirect', status: 303, location: '/app/apps/app-1' },
])('reports a stale $type without navigating away from the current destination', async (result) => {
  const root = await open(); find(root, 'Existing app').click(); await tick();
  find(root, 'Choose an App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Team app"]')!.click(); await tick();
  const pending = await submitEnhancedDeferred(root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!);
  find(root, 'Change App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Other app"]')!.click(); await tick();
  resetKitAppliedResults();
  await pending.finish(result as never); await tick(3);
  expect(root.textContent).toContain('The install of Helper in Team app could not be confirmed.');
  expect(root.textContent).toContain('Other app');
  expect(kitAppliedResults).toHaveLength(0);
  resetKitAppliedResults();
});

it('does not claim an install succeeded when the result names another App', async () => {
  const root = await open(); find(root, 'Existing app').click(); await tick();
  find(root, 'Choose an App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Team app"]')!.click(); await tick();
  const pending = await submitEnhancedDeferred(root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!);
  find(root, 'Change App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Other app"]')!.click(); await tick();
  const base = (props.data as { formSeeds: { existingAppForm: Record<string, unknown> } }).formSeeds.existingAppForm;
  await pending.finish({ type: 'success', status: 200, data: { form: { ...base, message: { type: 'success', text: 'Agent installed.', grantAppId: 'app-2' } } } }); await tick(3);
  expect(root.textContent).toContain('The install of Helper in Team app could not be confirmed.');
  expect(root.textContent).not.toContain('Helper was installed in Team app');
});

it('retains the submitted App id if the picker roster disappears before submit', async () => {
  const root = await open(); find(root, 'Existing app').click(); await tick();
  find(root, 'Choose an App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Team app"]')!.click(); await tick();
  const data = props.data as Record<string, unknown>;
  props.data = { ...data, existingApps: [] }; await tick(3);
  const pending = await submitEnhancedDeferred(root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!);
  props.data = { ...data, agent: { id: 'agent-2', name: 'Other', urn: 'hrn:agent:acme.com:other' } }; await tick(3);
  const base = (props.data as { formSeeds: { existingAppForm: Record<string, unknown> } }).formSeeds.existingAppForm;
  await pending.finish({ type: 'success', status: 200, data: { form: { ...base, message: { type: 'success', text: 'Agent installed.', grantAppId: 'app-1' } } } }); await tick(3);
  expect(root.textContent).toContain('Helper was installed in app-1');
  expect(root.querySelector('a[href="/app/apps/app-1/grants"]')).not.toBeNull();
});


it('fences a success when the destination changes right after it', async () => {
  const root = await open(); find(root, 'Existing app').click(); await tick();
  find(root, 'Choose an App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Team app"]')!.click(); await tick();
  const first = await submitEnhancedDeferred(root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!);
  const base = (props.data as { formSeeds: { existingAppForm: Record<string, unknown> } }).formSeeds.existingAppForm;
  const firstResult = first.finish({ type: 'success', status: 200, data: { form: { ...base, data: { _kind: 'installExistingApp', appId: 'app-1' }, message: { type: 'success', text: 'Agent installed.', grantAppId: 'app-1', grantRequests: { written: [], alreadyPending: [], skipped: [] } } } } });
  await firstResult; await tick(3);
  expect(root.textContent).toContain('No grant requests were reported.');
  find(root, 'Change App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Other app"]')!.click(); await tick();
  const current = root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!;
  const second = await submitEnhancedDeferred(current); await tick();
  expect(current.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true);
  expect(root.textContent).not.toContain('No grant requests were reported.');
  await second.finish({ type: 'failure', status: 400, data: { form: { ...base, message: { type: 'error', text: 'Not installed.' } } } });
});


// #2819: the generation guards in onResult are the fence for a result that lands
// after the destination changed. Each guard gets a case that is red without it.
it.each([
  ['valid success (the stale-branch guard)', true],
  ['malformed success (the current-generation guard)', false],
] as const)('fences a stale %s that arrives after the destination changed', async (_label, valid) => {
  const root = await open(); find(root, 'Existing app').click(); await tick();
  find(root, 'Choose an App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Team app"]')!.click(); await tick();
  const first = await submitEnhancedDeferred(root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!);
  find(root, 'Change App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Other app"]')!.click(); await tick();
  const form = root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!;
  const second = await submitEnhancedDeferred(form); await tick();
  const base = (props.data as { formSeeds: { existingAppForm: Record<string, unknown> } }).formSeeds.existingAppForm;
  await first.finish(valid
    ? { type: 'success', status: 200, data: { form: { ...base, data: { _kind: 'installExistingApp', appId: 'app-1' }, message: { type: 'success', text: 'Agent installed.', grantAppId: 'app-1', grantRequests: { written: [], alreadyPending: [], skipped: [] } } } } }
    : { type: 'success', status: 200, data: {} } as never);
  await tick(3);
  // The current destination stays pending and shows nothing from the stale result.
  expect(form.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true);
  expect(form.textContent).not.toContain('The install could not be confirmed.');
  expect(form.textContent).not.toContain('No grant requests were reported.');
  // The stale destination is reported by name, outside the current form.
  expect(root.textContent).toContain(valid ? 'Helper was installed in Team app' : 'The install of Helper in Team app could not be confirmed.');
  await second.finish({ type: 'failure', status: 400, data: { form: { ...base, data: { _kind: 'installExistingApp', appId: 'app-2' }, message: { type: 'error', text: 'Refused.' } } } });
});

it('does not claim completion for a success-shaped response carrying an error message', async () => {
  const root = await open(); find(root, 'Existing app').click(); await tick();
  find(root, 'Choose an App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Team app"]')!.click(); await tick();
  const form = root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!;
  const base = (props.data as { formSeeds: { existingAppForm: Record<string, unknown> } }).formSeeds.existingAppForm;
  resetNavigationCalls();
  await submitEnhancedWithResult(form, { type: 'success', status: 200, data: { form: { ...base, data: { _kind: 'installExistingApp', appId: 'app-1' }, message: { type: 'error', text: 'Install refused.' } } } }); await tick(3);
  expect(navigationCalls.filter((call) => call.fn === 'invalidateAll')).toHaveLength(0);
  expect(form.textContent).toContain('Install refused.');
});

it.each(['success', 'failure'] as const)('re-enables Install after a current %s response', async (type) => {
  const root = await open(); find(root, 'Existing app').click(); await tick();
  find(root, 'Choose an App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Team app"]')!.click(); await tick();
  const form = root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!;
  const pending = await submitEnhancedDeferred(form); await tick();
  expect(form.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true);
  const base = (props.data as { formSeeds: { existingAppForm: Record<string, unknown> } }).formSeeds.existingAppForm;
  const message = type === 'success' ? { type: 'success', text: 'Installed.', grantAppId: 'app-1' } : { type: 'error', text: 'Refused.' };
  await pending.finish({ type, status: type === 'success' ? 200 : 400, data: { form: { ...base, data: { _kind: 'installExistingApp', appId: 'app-1' }, message } } }); await tick(3);
  expect(form.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(false);
  expect(form.textContent).toContain(type === 'success' ? 'Installed.' : 'Refused.');
});

it('keeps B pending when a stale transport error from A arrives', async () => {
  const root = await open(); find(root, 'Existing app').click(); await tick();
  find(root, 'Choose an App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Team app"]')!.click(); await tick();
  const first = await submitEnhancedDeferred(root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!);
  find(root, 'Change App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Other app"]')!.click(); await tick();
  const form = root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!;
  const second = await submitEnhancedDeferred(form); await tick();
  await first.finish({ type: 'error', status: 500, error: new Error('transport') } as never); await tick(3);
  expect(form.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true);
  expect(form.textContent).not.toContain('The install could not be confirmed.');
  expect(root.textContent).toContain('The install of Helper in Team app could not be confirmed.');
  const base = (props.data as { formSeeds: { existingAppForm: Record<string, unknown> } }).formSeeds.existingAppForm;
  await second.finish({ type: 'failure', status: 400, data: { form: { ...base, data: { _kind: 'installExistingApp', appId: 'app-2' }, message: { type: 'error', text: 'Refused.' } } } }); await tick(3);
  expect(form.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(false);
});

it('A remains blocked after A to B to A while its install is in flight', async () => {
  const root = await open(); find(root, 'Existing app').click(); await tick();
  find(root, 'Choose an App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Team app"]')!.click(); await tick();
  const first = await submitEnhancedDeferred(root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!);
  find(root, 'Change App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Other app"]')!.click(); await tick();
  const b = root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!;
  expect(b.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(false);
  find(root, 'Change App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Team app"]')!.click(); await tick();
  const again = root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!;
  expect(again.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true);
  const base = (props.data as { formSeeds: { existingAppForm: Record<string, unknown> } }).formSeeds.existingAppForm;
  await first.finish({ type: 'failure', status: 400, data: { form: { ...base, data: { _kind: 'installExistingApp', appId: 'app-1' }, message: { type: 'error', text: 'Refused.' } } } });
  await tick(3);
  expect(again.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(false);
});

it.each([{}, { form: {} }, { form: { id: 'wrong-form', valid: true, errors: {} } }])('re-enables and reports an unconfirmed result when the action returns an unusable form', async (data) => {
  const root = await open(); find(root, 'Existing app').click(); await tick();
  find(root, 'Choose an App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Team app"]')!.click(); await tick();
  const form = root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!;
  await submitEnhancedWithRawResult(form, { type: 'success', status: 200, data }); await tick(3);
  expect(root.textContent).toContain('The install could not be confirmed.');
  expect(form.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(false);
});

it('announces an empty report once while keeping the report section visible', async () => {
  const root = await open(); find(root, 'Existing app').click(); await tick();
  const form = root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!;
  const base = (props.data as { formSeeds: { existingAppForm: Record<string, unknown> } }).formSeeds.existingAppForm;
  await submitEnhancedWithResult(form, { type: 'success', status: 200, data: { form: { ...base, message: { type: 'success', text: 'Agent installed.', grantAppId: 'app-1', grantRequests: { written: [], alreadyPending: [], skipped: [] } } } } }); await tick(3);
  expect(root.querySelector('section[aria-label="Grant requests"]')).not.toBeNull();
  expect([...root.querySelectorAll('p')].filter(p => p.textContent?.trim() === 'No grant requests were reported.')).toHaveLength(1);
});

it('keeps an old agent’s delayed result out of the new agent form', async () => {
  const root = await open(); find(root, 'Existing app').click(); await tick();
  find(root, 'Choose an App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Team app"]')!.click(); await tick();
  const pending = await submitEnhancedDeferred(root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!);
  const oldData = props.data as Record<string, unknown>;
  props.data = { ...oldData, agent: { id: 'agent-2', name: 'Other', urn: 'hrn:agent:acme.com:other' } }; await tick(3);
  const base = (oldData as { formSeeds: { existingAppForm: Record<string, unknown> } }).formSeeds.existingAppForm;
  await pending.finish({ type: 'success', status: 200, data: { form: { ...base, data: { _kind: 'installExistingApp', appId: 'app-1' }, message: { type: 'success', text: 'Installed old agent.', grantAppId: 'app-1', grantRequests: { written: [{ requestNodeId: 'old-agent-request', grantId: 'grant-old' }], alreadyPending: [], skipped: [] } } } } }); await tick(3);
  expect(root.querySelector('h1')?.textContent).toContain('Other');
  expect(root.textContent).not.toContain('old-agent-request');
  expect(root.textContent).toContain('Helper was installed in Team app');
});


it('tells the reader where to check a late unconfirmed install, and preserves another App choice', async () => {
  const root = await open(); find(root, 'Existing app').click(); await tick();
  find(root, 'Choose an App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Team app"]')!.click(); await tick();
  const pending = await submitEnhancedDeferred(root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!);
  find(root, 'Change App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Other app"]')!.click(); await tick();
  await pending.finish({ type: 'error', status: 500, error: new Error('transport') } as never); await tick(3);
  expect(root.textContent).toContain('The install of Helper in Team app could not be confirmed.');
  expect(root.querySelector<HTMLAnchorElement>('a[href="/app/apps/app-1?tab=agents"]')?.textContent).toContain('Check App agents');
  expect(root.textContent).toContain('Other app');
  find(root, 'Change App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Team app"]')!.click(); await tick();
  expect(root.querySelector<HTMLButtonElement>('form[action="?/installExisting"] button[type="submit"]')?.disabled).toBe(false);
});

it.each([{}, { form: {} }, { form: { id: 'installExistingApp', valid: 'yes', errors: {} } }])('handles an unusable failure form as unconfirmed', async (data) => {
  const root = await open(); find(root, 'Existing app').click(); await tick();
  find(root, 'Choose an App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Team app"]')!.click(); await tick();
  const form = root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!;
  await submitEnhancedWithRawResult(form, { type: 'failure', status: 400, data }); await tick(3);
  expect(root.textContent).toContain('The install could not be confirmed. Check the App’s Agents');
  expect(form.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(false);
});

it('restores keyboard focus to the App picker after a destination change remounts the form', async () => {
  const root = await open(); find(root, 'Existing app').click(); await tick();
  const trigger = find(root, 'Choose an App'); trigger.focus(); trigger.click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Team app"]')!.click(); await tick(5);
  expect(document.activeElement).toBe(find(root, 'Change App'));
});

it('rejects a programmatic duplicate submit after returning to an in-flight destination', async () => {
  const root = await open(); find(root, 'Existing app').click(); await tick();
  find(root, 'Choose an App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Team app"]')!.click(); await tick();
  const pending = await submitEnhancedDeferred(root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!);
  find(root, 'Change App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Other app"]')!.click(); await tick();
  find(root, 'Change App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Team app"]')!.click(); await tick();
  const form = root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!;
  const base = (props.data as { formSeeds: { existingAppForm: Record<string, unknown> } }).formSeeds.existingAppForm;
  const answer = { type: 'failure' as const, status: 400, data: { form: { ...base, data: { _kind: 'installExistingApp', appId: 'app-1' }, message: { type: 'error', text: 'Refused.' } } } };
  expect((await submitEnhancedWithResult(form, answer)).cancelled).toBe(true);
  await pending.finish(answer); await tick(3);
});


it('preserves the remaining late outcome card node when an earlier card is dismissed', async () => {
  const root = await open(); find(root, 'Existing app').click(); await tick();
  find(root, 'Choose an App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Team app"]')!.click(); await tick();
  const first = await submitEnhancedDeferred(root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!);
  find(root, 'Change App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Other app"]')!.click(); await tick();
  const second = await submitEnhancedDeferred(root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!);
  find(root, 'Change App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Team app"]')!.click(); await tick();
  const base = (props.data as { formSeeds: { existingAppForm: Record<string, unknown> } }).formSeeds.existingAppForm;
  const answer = (appId: string) => ({ type: 'success' as const, status: 200, data: { form: { ...base, data: { _kind: 'installExistingApp', appId }, message: { type: 'success', text: 'Installed.', grantAppId: appId } } } });
  await first.finish(answer('app-1')); await second.finish(answer('app-2')); await tick(5);
  const firstCard = root.querySelector<HTMLAnchorElement>('a[href="/app/apps/app-1/grants"]')!.closest('div.rounded-lg')!;
  const secondCard = root.querySelector<HTMLAnchorElement>('a[href="/app/apps/app-2/grants"]')!.closest('div.rounded-lg')!;
  [...firstCard.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent?.trim() === 'Dismiss')!.click(); await tick(3);
  expect(root.querySelector('a[href="/app/apps/app-1/grants"]')).toBeNull();
  expect(root.querySelector('a[href="/app/apps/app-2/grants"]')!.closest('div.rounded-lg')).toBe(secondCard);
});

it('keeps the confirmed report and App after the page reloads its fresh form data', async () => {
  const root = await open(); find(root, 'Existing app').click(); await tick();
  find(root, 'Choose an App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Team app"]')!.click(); await tick();
  const form = root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!;
  const base = (props.data as { formSeeds: { existingAppForm: Record<string, unknown> } }).formSeeds.existingAppForm;
  const fresh = await superValidate({ appId: '' }, zod4(installExistingAppSchema), { id: 'installExistingApp', errors: false });
  // Any other page-data reload (a layout invalidation, a focus revalidation) still rebinds the seed.
  const rebind = () => page.update(current => ({ ...current, status: 200, form: null, data: { formSeeds: { existingAppForm: fresh } } }));
  try {
    await submitEnhancedWithResult(form, { type: 'success', status: 200, data: { form: { ...base, data: { _kind: 'installExistingApp', appId: 'app-1' }, message: { type: 'success', text: 'Agent installed.', grantAppId: 'app-1', grantRequests: { written: [{ requestNodeId: 'retained-request', grantId: 'grant-1' }], alreadyPending: [], skipped: [] } } } } });
    await tick(10);
    expect(root.textContent).toContain('retained-request');
    expect(form.querySelector<HTMLInputElement>('input[name="appId"]')?.value).toBe('app-1');
    rebind(); await tick(15);
    expect(root.textContent).toContain('retained-request');
    expect(form.querySelector<HTMLInputElement>('input[name="appId"]')?.value).toBe('app-1');
  } finally { resetStubPage(); }
});

describe('#2783 late-outcome dismissals and focus return', () => {
  const pickTeam = async (root: HTMLElement) => {
    find(root, 'Existing app').click(); await tick();
    find(root, 'Choose an App').click(); await tick();
    root.querySelector<HTMLButtonElement>('[aria-label="Select Team app"]')!.click(); await tick();
    return root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!;
  };
  const answerFor = (appId: string) => {
    const base = (props.data as { formSeeds: { existingAppForm: Record<string, unknown> } }).formSeeds.existingAppForm;
    return { type: 'success' as const, status: 200, data: { form: { ...base, data: { _kind: 'installExistingApp', appId }, message: { type: 'success', text: 'Agent installed.', grantAppId: appId } } } };
  };

  it('names each late-outcome dismissal for its own destination and returns focus', async () => {
    const root = await open(); const form = await pickTeam(root);
    const pending = await submitEnhancedDeferred(form);
    find(root, 'Change App').click(); await tick();
    root.querySelector<HTMLButtonElement>('[aria-label="Select Other app"]')!.click(); await tick();
    await pending.finish(answerFor('app-1')); await tick(5);
    const card = root.querySelector<HTMLAnchorElement>('a[href="/app/apps/app-1/grants"]')!.closest('div.rounded-lg')!;
    const dismiss = [...card.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.trim() === 'Dismiss')!;
    expect(dismiss.getAttribute('aria-label')).toBe('Dismiss notice: Helper in Team app');
    dismiss.focus(); dismiss.click(); await tick(5);
    expect(document.activeElement).toBe(find(root, 'Change App'));
  });

  const lateCards = async (root: HTMLElement) => {
    const form = await pickTeam(root);
    const first = await submitEnhancedDeferred(form);
    find(root, 'Change App').click(); await tick();
    root.querySelector<HTMLButtonElement>('[aria-label="Select Other app"]')!.click(); await tick();
    const second = await submitEnhancedDeferred(root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!);
    find(root, 'Change App').click(); await tick();
    root.querySelector<HTMLButtonElement>('[aria-label="Select Team app"]')!.click(); await tick();
    await first.finish(answerFor('app-1')); await second.finish(answerFor('app-2')); await tick(5);
    const card = (appId: string) => root.querySelector<HTMLAnchorElement>(`a[href="/app/apps/${appId}/grants"]`)!.closest('div.rounded-lg') as HTMLElement;
    const dismissOf = (c: HTMLElement) => [...c.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.trim() === 'Dismiss')!;
    return { card, dismissOf };
  };

  it('keeps two late-outcome cards apart: each has its own label and dismissing one leaves the other', async () => {
    const root = await open(); const { card, dismissOf } = await lateCards(root);
    expect(dismissOf(card('app-1')).getAttribute('aria-label')).toBe('Dismiss notice: Helper in Team app');
    expect(dismissOf(card('app-2')).getAttribute('aria-label')).toBe('Dismiss notice: Helper in Other app');
    expect(root.querySelectorAll('a[href$="/grants"]')).toHaveLength(2);
    dismissOf(card('app-1')).click(); await tick(5);
    expect(root.querySelector('a[href="/app/apps/app-1/grants"]')).toBeNull();
    expect(root.querySelector('a[href="/app/apps/app-2/grants"]')).not.toBeNull();
  });

  // A key collision is not reachable through the UI today (every destination change retires the
  // generation and the in-flight guard refuses a second submit to one destination), so the key is pinned
  // at the source: it must be the per-submit request id, never the destination generation or the App id.
  it('keys late-outcome cards on the per-submit request id', () => {
    expect(pageSource).toMatch(/\{#each completedElsewhere as completed \(completed\.requestId\)\}/);
    expect(pageSource).toMatch(/item\.requestId !== completed\.requestId/);
  });

  it('does not move focus when an unfocused late-outcome dismissal is activated', async () => {
    const root = await open(); const { card, dismissOf } = await lateCards(root);
    const other = find(root, 'New app'); other.focus();
    dismissOf(card('app-1')).click(); await tick(5);
    expect(document.activeElement).toBe(other);
  });

  it('returns focus to the New app toggle when a focused late-outcome dismissal is used in New app mode', async () => {
    const root = await open(); const { card, dismissOf } = await lateCards(root);
    find(root, 'New app').click(); await tick();
    const dismiss = dismissOf(card('app-1')); dismiss.focus(); dismiss.click(); await tick(5);
    expect(document.activeElement).toBe(find(root, 'New app'));
  });
});

// #2777: a failed loader refresh makes Kit render the error boundary and unmount this page,
// destroying the in-memory report before any catch runs. Nothing this loader returns depends
// on an install, so the confirmed outcome must never be put behind a router refresh at all.
it('never refreshes page data after a confirmed install, so a failed refresh cannot unmount the report', async () => {
  const root = await open(); find(root, 'Existing app').click(); await tick();
  find(root, 'Choose an App').click(); await tick();
  root.querySelector<HTMLButtonElement>('[aria-label="Select Team app"]')!.click(); await tick();
  const form = root.querySelector<HTMLFormElement>('form[action="?/installExisting"]')!;
  const base = (props.data as { formSeeds: { existingAppForm: Record<string, unknown> } }).formSeeds.existingAppForm;
  resetNavigationCalls();
  vi.useFakeTimers();
  await submitEnhancedWithResult(form, { type: 'success', status: 200, data: { form: { ...base, data: { _kind: 'installExistingApp', appId: 'app-1' }, message: { type: 'success', text: 'Agent installed.', grantAppId: 'app-1', grantRequests: { written: [{ requestNodeId: 'kept-request', grantId: 'g1' }], alreadyPending: [], skipped: [{ requestNodeId: 'skipped-request', reason: 'x' }] } } } } });
  await tick(10);
  await vi.advanceTimersByTimeAsync(15_000); await tick(3);
  expect(navigationCalls.filter((call) => call.fn === 'invalidateAll')).toHaveLength(0);
  expect(root.textContent).toContain('kept-request');
  expect(root.textContent).toContain('skipped-request');
});
