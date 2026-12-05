/**
 * portal#2751 slice 14: the install page's new-App form names an `onError`. A POST that never got an answer
 * shows the unknown-outcome create copy (check the Apps before a second submit), never the transport text, and
 * the form submits again.
 */
import { afterEach, expect, it } from 'vitest';
import { superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { submitEnhanced, submitEnhancedWithResult, resetKitAppliedResults } from '$lib/test/stubs/app-forms';
import Page from './+page.svelte';
import { installAgentSchema, installExistingAppSchema } from './schema';

let mounted: Mounted<Record<string, unknown>> | null = null;
afterEach(() => { mounted?.unmount(); mounted = null; resetKitAppliedResults(); });

const networkFailure = () => ({ type: 'error', status: 500, error: new TypeError('Failed to fetch') }) as never;

it('shows the unknown-outcome create copy, not the transport text, and can submit again', async () => {
  const data = {
    org: { id: 'org-1', name: 'Acme', urn: 'hrn:org:acme.com' },
    agent: { id: 'agent-1', name: 'Helper', urn: 'hrn:agent:acme.com:helper' },
    existingApps: [], existingAppsFailed: false,
    formSeeds: { installForm: await superValidate({ name: 'Helper', urn: 'helper', appType: 'WORKSTATION' }, zod4(installAgentSchema), { errors: false }), existingAppForm: await superValidate({ appId: '' }, zod4(installExistingAppSchema), { id: 'installExistingApp', errors: false }) },
  };
  mounted = mountComponent(Page as never, reactiveProps<Record<string, unknown>>({ data, form: null }) as never) as Mounted<Record<string, unknown>>;
  await tick();
  const form = mounted.target.querySelector<HTMLFormElement>('form[action="?/install"]')!;
  const thrown: unknown[] = [];
  await submitEnhancedWithResult(form, networkFailure()).catch((e) => thrown.push(e));
  await tick(3);
  expect(thrown).toEqual([]);
  expect(mounted.target.textContent).toContain("We couldn't confirm that the App was created. Check your organization’s Apps before you try again, or it may be created twice.");
  expect(mounted.target.textContent).not.toContain('Failed to fetch');
  expect((await submitEnhanced(form)).cancelled).toBe(false);
});
