/**
 * portal#2751 (slice 3): the new App, new node and clone-agent forms name an `onError`. A POST that never got an
 * answer must show that form's own unknown-outcome copy, which sends the person to check where the result would
 * appear before they submit again (each is a create), never the transport text, and the form must submit again.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { submitEnhanced, submitEnhancedWithResult, resetKitAppliedResults } from '$lib/test/stubs/app-forms';
import AppNew from './apps/new/+page.svelte';
import { createPersonalAppSchema } from './apps/new/schema';
import NodeNew from './memories/[id]/nodes/new/+page.svelte';
import { createNodeSchema } from './memories/[id]/nodes/new/schema';
import AgentClone from './agents/[id]/clone/+page.svelte';
import { cloneAgentSchema } from './agents/[id]/clone/schema';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  resetKitAppliedResults();
});

const networkFailure = () => ({ type: 'error', status: 500, error: new TypeError('Failed to fetch') }) as never;

const graph = { id: 'm1', name: 'Test memory', urn: 'hrn:mem:acme:docs', schema: null };
const agent = { id: 'agent-1', name: 'Helper', urn: 'hrn:agent:acme.com:helper', description: null, organizationId: 'o', visibility: 'PUBLIC' };
const targets = [{ id: 'org-2', name: 'Beta', urn: 'hrn:org:beta.com' }];

const pages = [
  ['new App', AppNew, createPersonalAppSchema, { agents: [{ id: 'a1', urn: 'hrn:agent:acme.com:helper', name: 'Helper', description: null }], handle: 'me', existingAppUrns: [] }, { agentId: 'a1', name: 'My App', urn: 'my-app' }, 'your App was created', 'your Apps list'],
  ['new node', NodeNew, createNodeSchema, { graph, org: null, parentLoc: null, existingLocs: [], prefillLoc: '' }, { name: 'Notes', loc: 'notes' }, 'your node was created', "the memory's node list"],
  ['clone agent', AgentClone, cloneAgentSchema, { agent, targets }, { target: 'org-2', name: 'Helper copy', slug: 'helper-copy' }, 'the clone was created', "the organization's agents list"],
] as const;

describe('a create form whose POST fails at the network layer (slice 3)', () => {
  for (const [name, Page, schema, extra, values, what, checkIn] of pages) {
    it(`${name}: shows the unknown-outcome copy with where to check, not the transport text, and can submit again`, async () => {
      const m = mountComponent(Page as never, { data: { form: await superValidate(values as never, zod4(schema as never), { errors: false }), ...extra }, form: null } as never) as Mounted<Record<string, unknown>>;
      mounted.push(m);
      await tick(2);
      const form = m.target.querySelector<HTMLFormElement>('form')!;
      const thrown: unknown[] = [];
      await submitEnhancedWithResult(form, networkFailure()).catch((e) => thrown.push(e));
      await tick(3);
      expect(thrown).toEqual([]);
      expect(m.target.textContent).toContain(`${what}. Check ${checkIn} before you try again`);
      expect(m.target.textContent).not.toContain('Failed to fetch');
      expect((await submitEnhanced(form)).cancelled).toBe(false);
    });
  }
});
