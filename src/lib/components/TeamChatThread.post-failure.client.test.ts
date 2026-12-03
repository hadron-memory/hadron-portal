/**
 * portal#2751 slice 14: the team-chat composer names an `onError`. A post that never got an answer shows the
 * unknown-outcome send copy, never the transport text, keeps the draft, and the composer submits again. A later
 * answered success clears the copy.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { setStubPage } from '$lib/test/stubs/app-stores';
import { submitEnhanced, submitEnhancedWithResult, resetKitAppliedResults } from '$lib/test/stubs/app-forms';
import { postTeamChatMessageSchema } from '$lib/forms/team-chat-message-schema';
import TeamChatThread from './TeamChatThread.svelte';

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
  setStubPage('https://example.test/app/apps/a1', { appId: 'a1' });
  const postForm = await superValidate({ _kind: 'postTeamChatMessage', body: '' }, zod4(postTeamChatMessageSchema), { errors: false });
  mounted = mountComponent(TeamChatThread as never, { messages: [], total: 0, postForm, workerUrns: null, pollMs: 0 } as never) as Mounted<Record<string, unknown>>;
  await tick(3);
  const target = mounted.target;
  const textarea = target.querySelector<HTMLTextAreaElement>('#team-chat-body')!;
  textarea.value = 'hello team';
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
  await tick();
  return { target, textarea, form: textarea.closest('form')! as HTMLFormElement, postForm };
}

describe('the team-chat composer whose post fails at the network layer', () => {
  it('shows the unknown-outcome copy, not the transport text, keeps the draft, and can submit again', async () => {
    const { target, textarea, form } = await mountThread();
    const thrown: unknown[] = [];
    await submitEnhancedWithResult(form, networkFailure()).catch((e) => thrown.push(e));
    await tick(3);
    expect(thrown).toEqual([]);
    expect(target.textContent).toContain(COPY);
    expect(target.textContent).not.toContain('Failed to fetch');
    expect(textarea.value).toBe('hello team');
    expect((await submitEnhanced(form)).cancelled).toBe(false);
  });

  it('clears the copy when a later post is answered', async () => {
    const { target, form, postForm } = await mountThread();
    await submitEnhancedWithResult(form, networkFailure()).catch(() => {});
    await tick(3);
    expect(target.textContent).toContain(COPY);
    const ok = { ...postForm, valid: true, data: { _kind: 'postTeamChatMessage', body: 'hello team' }, message: { type: 'success', text: 'Posted.' } };
    await submitEnhancedWithResult(form, { type: 'success', status: 200, data: { form: ok } });
    await tick(3);
    expect(target.textContent).not.toContain(COPY);
  });
});
