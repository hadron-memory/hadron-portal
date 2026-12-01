/**
 * portal#2751 slice 13: the flow canvas's drag-to-connect form names an `onError`. A POST that never got an
 * answer shows the unknown-outcome create copy, never the transport text, and the form submits again.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { submitEnhanced, submitEnhancedWithResult, resetKitAppliedResults } from '$lib/test/stubs/app-forms';
import { createFlowEdgeSchema } from './schema';
import Page from './+page.svelte';

// jsdom has no ResizeObserver; Svelte Flow needs one to mount.
class StubResizeObserver { observe() {} unobserve() {} disconnect() {} }

let mounted: Mounted<Record<string, unknown>> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  document.body.replaceChildren();
  resetKitAppliedResults();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const networkFailure = () => ({ type: 'error', status: 500, error: new TypeError('Failed to fetch') }) as never;

describe('the flow canvas whose createEdge POST fails at the network layer', () => {
  it('shows the unknown-outcome copy, not the transport text, and can submit again', async () => {
    vi.stubGlobal('ResizeObserver', StubResizeObserver);
    const createEdgeForm = await superValidate({ _kind: 'createFlowEdge', sourceId: 'n1', targetId: 'n2' }, zod4(createFlowEdgeSchema), { errors: false });
    const data = {
      memoryId: 'm1', focusId: 'n1', focusName: 'Classify', canWriteMemory: true, referencesDropped: 0,
      canvas: { nodes: [], edges: [] }, edgeDetails: [], edgeForms: {}, fieldNodes: [], createEdgeForm,
    };
    mounted = mountComponent(Page as never, { data, form: null } as never) as Mounted<Record<string, unknown>>;
    await tick(5);
    const form = document.querySelector<HTMLFormElement>('form[action="?/createEdge"]');
    expect(form).not.toBeNull();
    const thrown: unknown[] = [];
    await submitEnhancedWithResult(form!, networkFailure()).catch((e) => thrown.push(e));
    await tick(3);
    expect(thrown).toEqual([]);
    expect(document.body.textContent).toContain("We couldn't confirm that the connection was created. Check the edges on this canvas after you reload the page before you try again");
    expect(document.body.textContent).not.toContain('Failed to fetch');
    expect((await submitEnhanced(form!)).cancelled).toBe(false);
  });
});
