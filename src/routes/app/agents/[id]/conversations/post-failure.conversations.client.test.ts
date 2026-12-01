/**
 * portal#2751 slice 11: the Conversations page's two forms and the shared-partial prompt form name an `onError`.
 * Adding a conversation or a rule is a create (the person checks the list first); saving a partial is a change.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { submitEnhanced, submitEnhancedWithResult, resetKitAppliedResults } from '$lib/test/stubs/app-forms';
import Page from './+page.svelte';
import PartialPromptForm from './PartialPromptForm.svelte';
import { addConversationSchema, addEdgeSchema } from './schema';
import { conversationPromptDefaults, conversationPromptSchema } from '$lib/flow/conversation-prompt-form';

let mounted: Mounted<Record<string, unknown>> | undefined;
beforeEach(() => { vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} }); });
afterEach(() => {
  vi.unstubAllGlobals();
  mounted?.unmount();
  mounted = undefined;
  document.body.replaceChildren();
  resetKitAppliedResults();
});

const networkFailure = () => ({ type: 'error', status: 500, error: new TypeError('Failed to fetch') }) as never;

async function openPage(form: unknown = null) {
  const data = {
    agent: { id: 'ag-1', name: 'Agent', urn: 'hrn:agent:acme.com:ag-1' },
    org: { id: 'org-1', name: 'Acme', urn: 'hrn:org:acme.com' },
    systemMemoryId: 'mem-1', prompts: [], systemNodes: [],
    addConversationForm: await superValidate({ systemMemoryId: 'mem-1', name: 'Intake' }, zod4(addConversationSchema), { errors: false }),
    addEdgeForm: await superValidate({ sourceNodeId: 'n1', targetNodeId: 'n2' }, zod4(addEdgeSchema), { errors: false }),
    addStageForms: {}, promptForms: {}, edgeForms: {}, stageExtractionForms: {}, conversationGoalForms: {}, conversationStartForms: {},
  };
  mounted = mountComponent(Page as never, { data, form } as never) as Mounted<Record<string, unknown>>;
  await tick(3);
}

async function failThenCheck(selector: string, copy: string) {
  const form = document.querySelector<HTMLFormElement>(selector)!;
  expect(form, selector).not.toBeNull();
  const thrown: unknown[] = [];
  await submitEnhancedWithResult(form, networkFailure()).catch((e) => thrown.push(e));
  await tick(3);
  expect(thrown).toEqual([]);
  expect(document.body.textContent).toContain(copy);
  expect(document.body.textContent).not.toContain('Failed to fetch');
  expect((await submitEnhanced(form)).cancelled).toBe(false);
}

describe('a Conversations page form whose POST fails at the network layer', () => {
  it('add conversation: shows the check-first copy, not the transport text, and can submit again', async () => {
    await openPage();
    await failThenCheck('form[action="?/addConversation"]', "We couldn't confirm that the conversation was created. Check the conversations on this page before you try again");
  });

  it('add rule (drag to connect): shows the check-first copy, not the transport text, and can submit again', async () => {
    await openPage();
    await failThenCheck('form[action="?/addEdge"]', "We couldn't confirm that the rule was created. Check the rules on this canvas before you try again");
  });

  it('add rule: the latest attempt\'s copy wins over an older banner error', async () => {
    await openPage({ error: 'An older refusal.' });
    expect(document.body.textContent).toContain('An older refusal.');
    await failThenCheck('form[action="?/addEdge"]', "We couldn't confirm that the rule was created. Check the rules on this canvas before you try again");
    expect(document.body.textContent).not.toContain('An older refusal.');
  });

  it('add rule: the next result, once it answers, is cleared by the next answered result', async () => {
    await openPage();
    const copy = "We couldn't confirm that the rule was created.";
    const form = document.querySelector<HTMLFormElement>('form[action="?/addEdge"]')!;
    await submitEnhancedWithResult(form, networkFailure()).catch(() => {});
    await tick(3);
    expect(document.body.textContent).toContain(copy);
    const answered = await superValidate({ sourceNodeId: 'n1', targetNodeId: 'n2' }, zod4(addEdgeSchema), { errors: false });
    answered.message = { type: 'error', text: 'That rule already exists.' };
    await submitEnhancedWithResult(form, { type: 'failure', status: 400, data: { form: answered } });
    await tick(3);
    expect(document.body.textContent).not.toContain(copy);
  });

  it('shared partial: shows the unknown-outcome copy, not the transport text, and can submit again', async () => {
    const form = await superValidate(conversationPromptDefaults({ loc: 'prompts:p', content: 'Hi' }, 'mem-1'), zod4(conversationPromptSchema), { errors: false });
    mounted = mountComponent(PartialPromptForm as never, { form, onCancel: () => {}, onSaved: () => {} } as never) as Mounted<Record<string, unknown>>;
    await tick(3);
    await failThenCheck('form[action="?/updatePrompt"]', "We couldn't confirm that the partial was saved. You can try again.");
  });
});
