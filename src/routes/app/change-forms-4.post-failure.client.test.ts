/**
 * portal#2751 slice 4: the account profile, invite, contact and Start-a-source forms name an `onError`. A POST that
 * never got an answer must show that form's own unknown-outcome copy (each is safe to repeat, so it says "You can
 * try again"), never the transport text, and the form must submit again.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { submitEnhanced, submitEnhancedWithResult, resetKitAppliedResults } from '$lib/test/stubs/app-forms';
import Account from './account/+page.svelte';
import { accountProfileSchema } from './account/schema';
import Invite from './account/invite/+page.svelte';
import { accountInviteSchema } from './account/invite/schema';
import Contact from '../contact/+page.svelte';
import { contactSchema } from '../contact/schema';
import StartBootSource from './agents/[id]/StartBootSource.svelte';
import { bootStartSchema } from './agents/[id]/schema';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  resetKitAppliedResults();
});

const networkFailure = () => ({ type: 'error', status: 500, error: new TypeError('Failed to fetch') }) as never;
const user = { id: 'u1', name: 'Ada', handle: 'ada', email: 'ada@example.com', githubUsername: null, avatarUrl: null };

const valid = (schema: unknown, values: unknown) => superValidate(values as never, zod4(schema as never), { errors: false });

const pages = [
  ['account profile', async () => ({ data: { user, form: await valid(accountProfileSchema, { name: 'Ada', handle: 'ada', email: 'ada@example.com' }) }, form: null }), Account, 'your profile was saved', true, false],
  ['invite', async () => ({ data: { form: await valid(accountInviteSchema, { inviteName: 'Bo', inviteEmail: 'bo@example.com', inviteGithub: '' }), prefillEmail: '' }, form: null }), Invite, 'your invitation was sent', false, true],
  ['contact', async () => ({ data: { form: await valid(contactSchema, { name: 'Ada', email: 'ada@example.com', message: 'Hello' }) }, form: null }), Contact, 'your message was sent', false, true],
  ['Start a source', async () => ({ seeded: true, initial: await superValidate({}, zod4(bootStartSchema), { id: 'bootStart:a', errors: false }) }), StartBootSource, 'the source was started', false, false],
] as const;

describe('a form whose POST fails at the network layer', () => {
  for (const [name, props, Page, what, needsEdit, isSend] of pages) {
    it(`${name}: shows the unknown-outcome copy, not the transport text, and can submit again`, async () => {
      const m = mountComponent(Page as never, (await props()) as never) as Mounted<Record<string, unknown>>;
      mounted.push(m);
      await tick(2);
      if (needsEdit) {
        [...m.target.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Edit')!.click();
        flushSync();
      }
      const form = m.target.querySelector<HTMLFormElement>('form[method="POST"]')!;
      const thrown: unknown[] = [];
      await submitEnhancedWithResult(form, networkFailure()).catch((e) => thrown.push(e));
      await tick(3);
      expect(thrown).toEqual([]);
      expect(m.target.textContent).toContain(`We couldn't confirm that ${what}.`);
      // A send is not safe to repeat: the copy must not invite a retry, and says it may be delivered twice.
      if (isSend) {
        expect(m.target.textContent).toContain('Sending it again may deliver it twice.');
        expect(m.target.textContent).not.toContain('You can try again.');
      } else expect(m.target.textContent).toContain('You can try again.');
      expect(m.target.textContent).not.toContain('Failed to fetch');
      expect((await submitEnhanced(form)).cancelled).toBe(false);
    });
  }
});
