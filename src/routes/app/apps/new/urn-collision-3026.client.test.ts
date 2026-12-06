import { afterEach, expect, it } from 'vitest';
import { superValidate, type SuperValidated } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import Page from './+page.svelte';
import { createPersonalAppSchema } from './schema';

let mounted: Mounted<Record<string, unknown>> | null = null;
afterEach(() => { mounted?.unmount(); mounted = null; });

async function mountWith(configure: (sv: SuperValidated<Record<string, unknown>>) => void) {
  const sv = await superValidate({ agentId: 'a', name: 'A', urn: 'taken', appType: 'WORKSTATION' }, zod4(createPersonalAppSchema), { errors: false });
  configure(sv);
  const data = { handle: 'h', loadFailed: false, existingAppUrns: [], agents: [{ id: 'a', urn: 'h:a', name: 'A' }], form: sv };
  mounted = mountComponent(Page as never, { data, form: { form: sv } } as never) as Mounted<Record<string, unknown>>;
  await tick();
  return mounted.target;
}

it('portal#3026: a URN collision is described on the URN input and raises one alert, not two', async () => {
  const target = await mountWith((sv) => { sv.valid = false; sv.errors = { urn: ['An app with that URN already exists.'] }; });
  const input = target.querySelector('#urn') as HTMLInputElement;
  expect(input.getAttribute('aria-invalid')).toBe('true');
  const ids = (input.getAttribute('aria-describedby') ?? '').split(' ');
  const err = target.querySelector('#urnError');
  expect(ids).toEqual(['urnError', 'urnHelp']);
  for (const id of ids) expect(target.querySelector('#' + id)).not.toBeNull();
  expect(err?.textContent).toContain('An app with that URN already exists.');
  expect(target.querySelectorAll('[role="alert"]').length).toBe(1);
});

it('portal#3026: with no URN error the input points only at its help text', async () => {
  const target = await mountWith(() => {});
  const input = target.querySelector('#urn') as HTMLInputElement;
  expect(input.getAttribute('aria-describedby')).toBe('urnHelp');
  expect(target.querySelector('#urnError')).toBeNull();
  for (const id of (input.getAttribute('aria-describedby') ?? '').split(' ')) expect(target.querySelector('#' + id)).not.toBeNull();
});
