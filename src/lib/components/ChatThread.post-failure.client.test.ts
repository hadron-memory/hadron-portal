/**
 * portal#2751 slice 14: the agent-chat composer names an `onError`. A send POST that never got an answer shows
 * the unknown-outcome send copy, never the transport text, and the composer submits again. A later answered
 * success clears the copy.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { setStubPage } from '$lib/test/stubs/app-stores';
import { submitEnhanced, submitEnhancedWithResult, resetKitAppliedResults } from '$lib/test/stubs/app-forms';
import { sendChatMessageSchema } from '$lib/forms/chat-message-schema';
import ChatThread from './ChatThread.svelte';

let mounted: Mounted<Record<string, unknown>> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  document.body.replaceChildren();
  resetKitAppliedResults();
  vi.restoreAllMocks();
});

const networkFailure = () => ({ type: 'error', status: 500, error: new TypeError('Failed to fetch') }) as never;
const COPY = "We couldn't confirm that your message was sent. Sending it again may deliver it twice.";

async function mountThread() {
  setStubPage('http://localhost/app/memories/m/nodes/n', {});
  const sendForm = await superValidate({ _kind: 'sendChatMessage', content: '' }, zod4(sendChatMessageSchema), { errors: false });
  mounted = mountComponent(ChatThread as never, { basePath: '/app/memories/m', memoryUrn: null, messages: [], sendForm, form: null } as never) as Mounted<Record<string, unknown>>;
  await tick(3);
  const target = mounted.target;
  const textarea = target.querySelector<HTMLTextAreaElement>('textarea[name=content]')!;
  textarea.value = 'hello there';
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
  await tick();
  return { target, form: textarea.closest('form')! as HTMLFormElement, sendForm };
}

describe('the agent-chat composer whose send POST fails at the network layer', () => {
  it('shows the unknown-outcome copy, not the transport text, and can submit again', async () => {
    const { target, form } = await mountThread();
    const thrown: unknown[] = [];
    await submitEnhancedWithResult(form, networkFailure()).catch((e) => thrown.push(e));
    await tick(3);
    expect(thrown).toEqual([]);
    expect(target.textContent).toContain(COPY);
    expect(target.textContent).not.toContain('Failed to fetch');
    expect((await submitEnhanced(form)).cancelled).toBe(false);
  });

  it('clears the copy when a later send is answered', async () => {
    const { target, form, sendForm } = await mountThread();
    await submitEnhancedWithResult(form, networkFailure()).catch(() => {});
    await tick(3);
    expect(target.textContent).toContain(COPY);
    const ok = { ...sendForm, valid: true, data: { _kind: 'sendChatMessage', content: 'hello there' }, message: { type: 'success', text: 'Sent.' } };
    await submitEnhancedWithResult(form, { type: 'success', status: 200, data: { form: ok } });
    await tick(3);
    expect(target.textContent).not.toContain(COPY);
  });
});
