import { afterEach, expect, it, vi } from 'vitest';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import ConversationEdgePanel from './ConversationEdgePanel.svelte';
import { conversationEdgePanelDefaults, conversationEdgePanelSchema } from '$lib/flow/conversation-edge-panel-form';

vi.mock('$app/forms', async (importOriginal) => {
  const original = await importOriginal<typeof import('$app/forms')>();
  const { realKitEnhance } = await import('$lib/test/real-kit-forms');
  return { ...original, enhance: realKitEnhance() };
});
let mounted: Mounted<Record<string, unknown>> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.restoreAllMocks();
});

it.each([false, true])('delete confirm %s controls request', async (accepted) => {
  const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(accepted);
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => {}));
  const edge = {
    id: 'e1', name: 'r', sourceId: 's', sourceLabel: 'A', targetId: 't', targetLabel: 'B',
    targetUrn: null, priority: 0, condition: null, timing: null, behavior: null, data: {},
  };
  const form = await superValidate(conversationEdgePanelDefaults(edge), zod4(conversationEdgePanelSchema), { errors: false });
  mounted = mountComponent(ConversationEdgePanel as never, { edge, form, saved: false, error: null, onClose: () => {} } as never) as Mounted<Record<string, unknown>>;
  await tick(5);
  const formElement = mounted.target.querySelector<HTMLFormElement>('form[action="?/deleteEdge"]')!;
  formElement.requestSubmit();
  await vi.waitFor(() => expect(window.confirm).toHaveBeenCalled());
  if (accepted) {
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
  } else {
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(fetchSpy).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(formElement.querySelector<HTMLButtonElement>('[type=submit]')!.disabled).toBe(false));
    confirmSpy.mockReturnValue(true);
    formElement.requestSubmit();
    await vi.waitFor(() => expect(confirmSpy).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
    expect(String(fetchSpy.mock.calls[0][0])).toContain('?/deleteEdge');
    expect((fetchSpy.mock.calls[0][1]?.body as URLSearchParams).get('edgeId')).toBe('e1');
  }
});
