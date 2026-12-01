/**
 * portal#2802 — the Sharing page's three error banners (role change, revoke, create) are readable in
 * both themes: light colours as the base and `dark:` variants for the dark theme, the same pairing as
 * the invite banner (portal#1398, `src/routes/app/account/invite/error-banner.client.test.ts`).
 * They were `border-red-800 bg-red-950 text-red-300` alone: a dark maroon box on a light page.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { setStubPage } from '$lib/test/stubs/app-stores';
import { createShareSchema, revokeShareSchema, updateShareRoleSchema } from './schema';
import Page from './+page.svelte';

let mounted: Mounted<Record<string, unknown>> | undefined;
afterEach(() => { mounted?.unmount(); mounted = undefined; });

type Which = 'create' | 'role' | 'revoke';
const TEXT: Record<Which, string> = {
  create: 'We could not confirm that the grant was created.',
  role: 'We could not confirm that the role changed.',
  revoke: 'We could not confirm that the access was removed.',
};

/** Mount the page as the memory's owner with ONE form carrying an unconfirmed-POST error message. */
async function mountWithError(which: Which): Promise<HTMLElement> {
  setStubPage('https://example.test/app/memories/mem-1/share', { id: 'mem-1' });
  const [createForm, roleForm, revokeForm] = await Promise.all([
    superValidate({ granteeRef: '', role: 'reader' as const }, zod4(createShareSchema), { errors: false }),
    superValidate(zod4(updateShareRoleSchema), { errors: false }),
    superValidate(zod4(revokeShareSchema), { errors: false }),
  ]);
  const forms = { create: createForm, role: roleForm, revoke: revokeForm };
  forms[which].message = { type: 'error', text: TEXT[which], unconfirmed: true } as never;
  mounted = mountComponent(Page as never, {
    data: {
      shareMemory: { id: 'mem-1', name: 'Notes', urn: 'hrn:mem:acme.com:notes', class: 'personal', userId: 'owner-1', shareable: true, canSeeShares: true, shares: [] },
      shares: [],
      user: { id: 'owner-1', handle: 'holger', roles: [] },
      createForm, roleForm, revokeForm,
    },
    form: null,
  } as never) as Mounted<Record<string, unknown>>;
  await tick(2);
  return mounted.target;
}

const LIGHT_AND_DARK = ['border-red-300', 'bg-red-50', 'text-red-700', 'dark:border-red-800', 'dark:bg-red-950', 'dark:text-red-200'];

describe('Sharing page error banners carry both themes (portal#2802)', () => {
  for (const which of ['create', 'role', 'revoke'] as const) {
    it(`the ${which} error banner announces its text with light colours and dark: variants`, async () => {
      const root = await mountWithError(which);
      const alerts = [...root.querySelectorAll('[role="alert"]')].filter((a) => a.textContent?.trim() === TEXT[which]);
      expect(alerts, 'one banner carries the error text').toHaveLength(1);
      const classes = alerts[0]!.className.split(/\s+/);
      for (const token of LIGHT_AND_DARK) expect(classes, token).toContain(token);
      // The dark-only trio must not be the base style any more.
      for (const token of ['border-red-800', 'bg-red-950', 'text-red-300']) expect(classes, token).not.toContain(token);
    });
  }
});
