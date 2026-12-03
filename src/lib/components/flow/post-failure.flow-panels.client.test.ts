/**
 * portal#2751: the four flow canvas panels name an `onError`. A POST that never got an answer must show that
 * form's own unknown-outcome copy, never the transport text, and the form must submit again. Adding a stage is a
 * create (the person checks the canvas first); the rest are changes that are safe to repeat.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { submitEnhanced, submitEnhancedWithResult, resetKitAppliedResults } from '$lib/test/stubs/app-forms';
import ConversationEdgePanel from './ConversationEdgePanel.svelte';
import ConversationInfoPanel from './ConversationInfoPanel.svelte';
import ConversationStagePanel from './ConversationStagePanel.svelte';
import FlowEdgePanel from './FlowEdgePanel.svelte';
import { conversationEdgePanelDefaults, conversationEdgePanelSchema } from '$lib/flow/conversation-edge-panel-form';
import { conversationEntryConditionDefaults, conversationEntryConditionSchema } from '$lib/flow/conversation-entry-condition-form';
import { conversationMoveDefaults, conversationMoveSchema } from '$lib/flow/conversation-move-form';
import { conversationGoalsDefaults, conversationGoalsSchema } from '$lib/flow/conversation-goals-form';
import { addStageDefaults, addStageSchema } from '$lib/flow/conversation-add-stage-form';
import { conversationPromptDefaults, conversationPromptSchema } from '$lib/flow/conversation-prompt-form';
import { conversationStageExtractionDefaults, conversationStageExtractionSchema } from '$lib/flow/conversation-stage-extraction-form';
import { flowEdgePanelDefaults, flowEdgePanelSchema } from '$lib/flow/edge-panel-form';

let mounted: Mounted<Record<string, unknown>> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  document.body.replaceChildren();
  resetKitAppliedResults();
  vi.restoreAllMocks();
});

const networkFailure = () => ({ type: 'error', status: 500, error: new TypeError('Failed to fetch') }) as never;
const validated = (schema: unknown, data: object, id?: string) => superValidate(data as never, zod4(schema as never), { errors: false, ...(id ? { id } : {}) });
const mount = (C: unknown, props: object) => (mounted = mountComponent(C as never, props as never) as Mounted<Record<string, unknown>>);

async function conversationEdge() {
  const edge = { id: 'e1', name: 'r', sourceId: 's', sourceLabel: 'Intake', targetId: 't', targetLabel: 'Wrap up', targetUrn: null, priority: 0, condition: null, timing: null, behavior: null, data: {} };
  return mount(ConversationEdgePanel, { edge, form: await validated(conversationEdgePanelSchema, conversationEdgePanelDefaults(edge as never)), saved: false, error: null, onClose: () => {} });
}

async function flowEdge() {
  const edge = { id: 'e1', name: 'r', loc: 'edges:r', priority: 0, condition: null, sourceId: 's', sourceLoc: 'a', sourceName: 'A', targetId: 't', targetLoc: 'b', targetName: 'B' };
  return mount(FlowEdgePanel, { edge, form: await validated(flowEdgePanelSchema, flowEdgePanelDefaults(edge)), siblings: [edge], flowFields: [], basePath: '/app/x', saved: false, error: null, onClose: () => {} });
}

async function stage() {
  const s = { id: 'st1', loc: 'conversations:demo:intake', label: 'Intake', promptRef: 'prompts:intake', promptContent: 'Hi', extractionSpec: [] };
  return mount(ConversationStagePanel, {
    stage: s, promptForm: await validated(conversationPromptSchema, conversationPromptDefaults({ loc: 'prompts:intake', content: 'Hi' }, 'mem-1')), promptSaved: null, promptError: null,
    extractionForm: await validated(conversationStageExtractionSchema, conversationStageExtractionDefaults(s, 'mem-1')), extractionSaved: null, extractionError: null,
    rules: [], systemMemoryId: 'mem-1', onClose: () => {}, onSelectEdge: () => {},
  });
}

async function info() {
  const loc = 'conversations:demo';
  const conversation = { id: 'c1', loc, label: 'Demo', isSetup: false, isFallback: false, startOrder: 2, startTotal: 4, entryCondition: null, goalDescriptions: [], goalSignals: [], stages: [] };
  return mount(ConversationInfoPanel, {
    conversation,
    goalsForm: await validated(conversationGoalsSchema, conversationGoalsDefaults({ loc, goalDescriptions: [], goalSignals: [] }, 'mem-1')), goalsSaved: null, goalsError: null,
    addStageForm: await validated(addStageSchema, addStageDefaults({ loc }, 'mem-1')), addStageSaved: null, addStageError: null,
    startConditionForm: await validated(conversationEntryConditionSchema, conversationEntryConditionDefaults({ loc, entryCondition: null }, 'mem-1'), 'conversationEntryCondition'), startConditionSaved: null, startConditionError: null,
    moveForm: await validated(conversationMoveSchema, conversationMoveDefaults({ loc }, 'mem-1'), 'conversationMove'), moveError: null,
    publishState: 'unknown', onClose: () => {}, onSelectNode: () => {},
  });
}

const cases: ReadonlyArray<readonly [string, () => Promise<Mounted<Record<string, unknown>>>, string, string]> = [
  ['conversation edge: save', conversationEdge, 'form[action="?/updateEdge"]', "We couldn't confirm that the rule was saved. You can try again."],
  ['conversation edge: delete', conversationEdge, 'form[action="?/deleteEdge"]', "We couldn't confirm that the rule was deleted. You can try again."],
  ['flow edge: save', flowEdge, 'form[action="?/updateEdge"]', "We couldn't confirm that the edge was saved. You can try again."],
  ['stage: prompt', stage, 'form[action="?/updatePrompt"]', "We couldn't confirm that the prompt was saved. You can try again."],
  ['stage: extraction spec', stage, 'form[action="?/updateExtractionSpec"]', "We couldn't confirm that the extraction spec was saved. You can try again."],
  ['conversation: move', info, 'form[action="?/moveConversation"]', "We couldn't confirm that the conversation was moved. You can try again."],
  ['conversation: start condition', info, 'form[action="?/updateEntryCondition"]', "We couldn't confirm that the start condition was saved. You can try again."],
  ['conversation: goals', info, 'form[action="?/updateGoals"]', "We couldn't confirm that the goals were saved. You can try again."],
  ['conversation: add stage', info, 'form[action="?/addStage"]', "We couldn't confirm that the stage was created. Check the stages on this canvas before you try again"],
];

describe('a flow panel form whose POST fails at the network layer', () => {
  for (const [name, open, selector, copy] of cases) {
    it(`${name}: shows the unknown-outcome copy, not the transport text, and can submit again`, async () => {
      if (name === 'conversation edge: delete') vi.spyOn(window, 'confirm').mockReturnValue(true);
      await open();
      await tick(5);
      const form = document.querySelector<HTMLFormElement>(selector)!;
      expect(form).not.toBeNull();
      const thrown: unknown[] = [];
      await submitEnhancedWithResult(form, networkFailure()).catch((e) => thrown.push(e));
      await tick(3);
      expect(thrown).toEqual([]);
      expect(document.body.textContent).toContain(copy);
      expect(document.body.textContent).not.toContain('Failed to fetch');
      expect((await submitEnhanced(form)).cancelled).toBe(false);
    });
  }
});
