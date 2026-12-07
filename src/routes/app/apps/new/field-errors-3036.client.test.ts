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

const ERRORS = { agentId: ['Agent error.'], name: ['Name error.'], urn: ['URN error.'], appType: ['Type error.'] };
const FIELDS = [
  { id: 'agentId', err: 'agentIdError' },
  { id: 'name', err: 'nameError' },
  { id: 'urn', err: 'urnError' },
  { id: 'appType', err: 'appTypeError' },
];

it.each([['name', 'nameError'], ['appType', 'appTypeError']])('portal#3036: the %s error is described by its input and the id resolves', async (field, errId) => {
  const target = await mountWith((sv) => { sv.valid = false; sv.errors = { [field]: ERRORS[field as keyof typeof ERRORS] }; });
  const el = target.querySelector('#' + field) as HTMLElement;
  expect(el.getAttribute('aria-describedby')).toBe(errId);
  expect(target.querySelector('#' + errId)?.textContent).toContain(ERRORS[field as keyof typeof ERRORS][0]);
});

it('portal#3036: with no Name or App type error the inputs carry no aria-describedby', async () => {
  const target = await mountWith(() => {});
  expect(target.querySelector('#name')?.hasAttribute('aria-describedby')).toBe(false);
  expect(target.querySelector('#appType')?.hasAttribute('aria-describedby')).toBe(false);
});

it.each(FIELDS)('portal#3036: an errored $id field has one border colour, red, also on focus', async ({ id }) => {
  const target = await mountWith((sv) => { sv.valid = false; sv.errors = ERRORS; });
  const cls = (target.querySelector('#' + id) as HTMLElement).className.split(/\s+/);
  expect(cls).toContain('border-red-500!');
  expect(cls).toContain('focus:border-red-500!');
  expect(cls).not.toContain('border-zinc-300');
  expect(cls).not.toContain('dark:border-zinc-700');
});

it.each(FIELDS)('portal#3036: a valid $id field keeps its neutral border', async ({ id }) => {
  const target = await mountWith(() => {});
  const cls = (target.querySelector('#' + id) as HTMLElement).className.split(/\s+/);
  expect(cls).toContain('border-zinc-300');
  expect(cls).toContain('dark:border-zinc-700');
  expect(cls).not.toContain('border-red-500!');
});

it('portal#3036: the URN help text is text-zinc-500 with a dark:text-zinc-400 variant', async () => {
  const target = await mountWith(() => {});
  const cls = (target.querySelector('#urnHelp') as HTMLElement).className.split(/\s+/);
  expect(cls).toContain('text-zinc-500');
  expect(cls).toContain('dark:text-zinc-400');
  expect(cls).not.toContain('text-zinc-400');
});
