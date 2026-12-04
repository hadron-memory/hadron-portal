import { afterEach, expect, it } from 'vitest';
import { superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import Page from './+page.svelte';
import { createPersonalAppSchema } from './schema';

let mounted: Mounted<Record<string, unknown>> | null = null;
afterEach(() => { mounted?.unmount(); mounted = null; });

it('portal#2979: after a create with a report there is no form to submit again', async () => {
  const sv = await superValidate({ agentId: 'a', name: 'A', urn: 'a', appType: 'WORKSTATION' }, zod4(createPersonalAppSchema), { errors: false });
  (sv as any).message = { type: 'success', text: 'App created.', createdHref: '/app/apps/new-1', grantOutcome: { kind: 'unavailable' } };
  const data = { handle: 'h', loadFailed: false, existingAppUrns: [], agents: [{ id: 'a', urn: 'h:a', name: 'A' }], form: sv };
  mounted = mountComponent(Page as never, { data, form: { form: sv } } as never) as Mounted<Record<string, unknown>>;
  await tick();
  expect(mounted.target.textContent).toContain('The grant request report could not be read.');
  expect(mounted.target.querySelector('a[href="/app/apps/new-1"]')).not.toBeNull();
  expect(mounted.target.querySelector('form')).toBeNull();
});
