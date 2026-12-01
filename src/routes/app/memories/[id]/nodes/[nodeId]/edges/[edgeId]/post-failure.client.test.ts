/**
 * portal#2751 slice 12: the edge editor's save and delete forms name an `onError`. A POST that never got an
 * answer shows that form's own unknown-outcome copy, never the transport text, and the form submits again.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { submitEnhanced, submitEnhancedWithResult, resetKitAppliedResults } from '$lib/test/stubs/app-forms';
import { edgeDeleteSchema, edgeUpdateSchema } from './schema';
import Page from './+page.svelte';

let mounted: Mounted<Record<string, unknown>> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  document.body.replaceChildren();
  resetKitAppliedResults();
  vi.restoreAllMocks();
});

const networkFailure = () => ({ type: 'error', status: 500, error: new TypeError('Failed to fetch') }) as never;
const graph = { id: 'm1', urn: 'hrn:mem:acme.com:flows', name: 'Flows' };
const target = { id: 'n2', loc: 'act', name: 'Act', description: null, tags: [], memory: { id: 'm1', urn: 'hrn:mem:acme.com:flows' } };
const edge = { id: 'e1', name: 'documents', loc: 'classify:documents:act', description: null, isRunnable: false, condition: null, priority: 0, data: null, target };
const host = { id: 'n1', memoryId: 'm1', loc: 'classify', name: 'Classify', data: null, memory: { id: 'm1', urn: 'hrn:mem:acme.com:flows', name: 'Flows' }, outgoingEdges: [edge], incomingEdges: [] };

async function open() {
  const form = await superValidate({ _kind: 'updateEdge', name: edge.name, description: '', isRunnable: false, priority: '0', condition: 'null', data: '' }, zod4(edgeUpdateSchema), { errors: false });
  const deleteForm = await superValidate({}, zod4(edgeDeleteSchema), { errors: false });
  mounted = mountComponent(Page as never, { data: { graph, host, edge, flowFields: [], form, deleteForm }, form: null } as never) as Mounted<Record<string, unknown>>;
  await tick(5);
}

const cases: ReadonlyArray<readonly [string, string, string]> = [
  ['save', 'form[action="?/update"]', "We couldn't confirm that the edge was saved. You can try again."],
  ['delete', 'form[action="?/delete"]', "We couldn't confirm that the edge was deleted. You can try again."],
];

describe('the edge editor whose POST fails at the network layer', () => {
  for (const [name, selector, copy] of cases) {
    it(`${name}: shows the unknown-outcome copy, not the transport text, and can submit again`, async () => {
      await open();
      if (name === 'delete') {
        [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Delete edge')!.click();
        await tick(3);
      }
      const form = document.querySelector<HTMLFormElement>(selector);
      expect(form).not.toBeNull();
      const thrown: unknown[] = [];
      await submitEnhancedWithResult(form!, networkFailure()).catch((e) => thrown.push(e));
      await tick(3);
      expect(thrown).toEqual([]);
      expect(document.body.textContent).toContain(copy);
      expect(document.body.textContent).not.toContain('Failed to fetch');
      expect((await submitEnhanced(form!)).cancelled).toBe(false);
    });
  }

  it('a failed save does not hide a later failed delete: each shows its own outcome', async () => {
    await open();
    const save = document.querySelector<HTMLFormElement>('form[action="?/update"]')!;
    await submitEnhancedWithResult(save, networkFailure());
    await tick(3);
    [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Delete edge')!.click();
    await tick(3);
    await submitEnhancedWithResult(document.querySelector<HTMLFormElement>('form[action="?/delete"]')!, networkFailure());
    await tick(3);
    expect(document.body.textContent).toContain("We couldn't confirm that the edge was saved.");
    expect(document.body.textContent).toContain("We couldn't confirm that the edge was deleted.");
  });
});
