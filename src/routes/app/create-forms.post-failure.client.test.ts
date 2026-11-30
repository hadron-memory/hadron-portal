/**
 * portal#2751 (slice 2): each create form on the org, memory and agent pages names an `onError`. A POST that
 * never got an answer must show that form's own unknown-outcome copy, which sends the person to check the list
 * before they submit again (a create may have gone through), never the transport text, and the form must be
 * able to submit again.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { submitEnhanced, submitEnhancedWithResult, resetKitAppliedResults } from '$lib/test/stubs/app-forms';
import OrgNew from './orgs/new/+page.svelte';
import { createOrganizationSchema } from './orgs/new/schema';
import MemoryNew from './memories/new/+page.svelte';
import { createPersonalMemorySchema } from './memories/new/schema';
import AgentNew from './agents/new/+page.svelte';
import { createPersonalAgentSchema } from './agents/new/schema';
import OrgMemoryNew from './orgs/[id]/memories/new/+page.svelte';
import { createMemorySchema } from './orgs/[id]/memories/new/schema';
import OrgAgentNew from './orgs/[id]/agents/new/+page.svelte';
import { createAgentSchema } from './orgs/[id]/agents/new/schema';
import Chatbot from './orgs/[id]/create-chatbot/+page.svelte';
import { createChatbotSchema } from './orgs/[id]/create-chatbot/schema';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  resetKitAppliedResults();
});

const org = { id: 'o1', name: 'Acme', urn: 'hrn:org:acme.com' };
const networkFailure = () => ({ type: 'error', status: 500, error: new TypeError('Failed to fetch') }) as never;

const pages = [
  ['new organization', OrgNew, createOrganizationSchema, {}, 'the organization was created', 'your organizations list'],
  ['new personal memory', MemoryNew, createPersonalMemorySchema, {}, 'your memory was created', 'your memories list'],
  ['new personal agent', AgentNew, createPersonalAgentSchema, {}, 'your agent was created', 'your agents list'],
  ['new org memory', OrgMemoryNew, createMemorySchema, { org }, 'the memory was created', "the organization's memories list"],
  ['new org agent', OrgAgentNew, createAgentSchema, { org }, 'the agent was created', "the organization's agents list"],
  ['create chatbot', Chatbot, createChatbotSchema, { org }, 'the chatbot agent was created', "the organization's agents list"],
] as const;

describe('a create form whose POST fails at the network layer', () => {
  for (const [name, Page, schema, extra, what, checkIn] of pages) {
    it(`${name}: shows the unknown-outcome copy with where to check, not the transport text, and can submit again`, async () => {
      const m = mountComponent(Page as never, { data: { form: await superValidate(zod4(schema as never), { errors: false }), prefillSlug: '', prefillUrn: '', ...extra }, form: null } as never) as Mounted<Record<string, unknown>>;
      mounted.push(m);
      await tick(2);
      const form = m.target.querySelector<HTMLFormElement>('form')!;
      const thrown: unknown[] = [];
      await submitEnhancedWithResult(form, networkFailure()).catch((e) => thrown.push(e));
      await tick(3);
      expect(thrown).toEqual([]);
      expect(m.target.textContent).toMatch(/couldn't confirm/i);
      expect(m.target.textContent).toContain(`${what}. Check ${checkIn} before you try again`);
      expect(m.target.textContent).toMatch(/before you try again/i);
      expect(m.target.textContent).not.toContain('Failed to fetch');
      expect((await submitEnhanced(form)).cancelled).toBe(false);
    });
  }
});
