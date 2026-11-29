/**
 * portal#2632: after a SUCCESSFUL post, keyboard focus returns to the composer.
 *
 * CLIENT lane: the composer is `disabled` while the post is in flight, which
 * drops focus to the body; the success path must hand it back. The stub
 * `applyAction` also resets focus to the body, as kit does.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { setStubPage } from '$lib/test/stubs/app-stores';
import { submitEnhancedDeferred } from '$lib/test/stubs/app-forms';
import { postTeamChatMessageSchema } from '$lib/forms/team-chat-message-schema';
import TeamChatThread from './TeamChatThread.svelte';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  vi.useRealTimers();
});

async function mountComposer() {
  setStubPage('https://example.test/app/apps/a1', { appId: 'a1' });
  const postForm = await superValidate(zod4(postTeamChatMessageSchema), { errors: false });
  const m = mountComponent(TeamChatThread as never, {
    messages: [], total: 0, postForm, workerUrns: null,
  } as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await tick(2);
  return m;
}

/** What a browser does when the focused control becomes disabled; jsdom does not. */
function dropFocusToBody() {
  (document.activeElement as HTMLElement | null)?.blur();
  document.body.setAttribute('tabindex', '-1');
  document.body.focus();
  document.body.removeAttribute('tabindex');
}

async function startPost(target: HTMLElement, body: string) {
  const composer = target.querySelector<HTMLTextAreaElement>('#team-chat-body')!;
  composer.focus();
  composer.value = body;
  composer.dispatchEvent(new Event('input', { bubbles: true }));
  await tick(2);
  const pending = await submitEnhancedDeferred(target.querySelector('form')!);
  await tick(2);
  return { composer, pending };
}

const succeed = async (body: string) =>
  ({
    type: 'success' as const,
    status: 200,
    data: {
      form: {
        ...(await superValidate({ _kind: 'postTeamChatMessage', body }, zod4(postTeamChatMessageSchema), { errors: false })),
        valid: true,
        message: { type: 'success', text: 'Posted.' },
      },
    },
  });

describe('TeamChatThread — composer focus after a post (#2632)', () => {
  it('returns focus to the composer once a successful post settles', async () => {
    const { target } = await mountComposer();
    const { composer, pending } = await startPost(target, 'hello');
    // Disabled while posting: a real browser drops focus to the body (jsdom
    // does not model that).
    expect(composer.disabled).toBe(true);
    dropFocusToBody();
    expect(document.activeElement).toBe(document.body);

    await pending.finish(await succeed('hello'));
    await tick(5);

    expect(composer.disabled).toBe(false);
    expect(composer.value).toBe('');
    expect(document.activeElement).toBe(composer);
  });

  it('does not take focus from a control the reader has already moved to', async () => {
    const { target } = await mountComposer();
    const { composer, pending } = await startPost(target, 'hello');
    dropFocusToBody();
    const other = document.createElement('button');
    target.appendChild(other);

    await pending.finish(await succeed('hello'));
    // Kit has reset focus to the body; the reader now moves to another control
    // before the composer's refocus runs.
    other.focus();
    await tick(5);

    expect(document.activeElement).toBe(other);
    expect(document.activeElement).not.toBe(composer);
    other.remove();
  });

  it('does not move focus when the post fails', async () => {
    const { target } = await mountComposer();
    const { composer, pending } = await startPost(target, 'hello');
    const f = await superValidate({ _kind: 'postTeamChatMessage', body: 'hello' }, zod4(postTeamChatMessageSchema), { errors: false });
    await pending.finish({
      type: 'success', status: 200,
      data: { form: { ...f, valid: true, message: { type: 'error', text: 'Nope.' } } },
    });
    await tick(5);
    expect(document.activeElement).not.toBe(composer);
  });
});
