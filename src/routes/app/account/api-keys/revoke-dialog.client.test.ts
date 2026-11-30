// portal#2841: the Revoke confirmation is a modal in behaviour, not only in
// markup. It takes focus on Cancel, keeps Tab inside, and Escape closes it and
// returns focus to the row's ⋯ trigger.
//
// jsdom has no layout, so `offsetWidth` is mocked or the focus trap's
// rendered-ness filter drops every control. Hidden inputs stay 0, as in a
// browser. jsdom also never moves focus on Tab: only the trap's own wrap and
// recapture are observable here.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { submitEnhanced, submitEnhancedDeferred, submitEnhancedWithRawResult, submitEnhancedWithResult } from '$lib/test/stubs/app-forms';
import { setStubPage } from '$lib/test/stubs/app-stores';
import { resetNavigationCalls } from '$lib/test/stubs/app-navigation';
import Page from './+page.svelte';
import { createUserApiKeySchema, revokeUserApiKeySchema } from './schema';

let mounted: ReturnType<typeof mountComponent> | undefined;
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this instanceof HTMLInputElement && this.type === 'hidden' ? 0 : 100;
  });
});
afterEach(() => { mounted?.unmount(); mounted = undefined; vi.restoreAllMocks(); resetNavigationCalls(); });

const key = (id: string) =>
  ({ id, keyPreview: `pv${id}`, label: `label-${id}`, createdAt: '2026-10-28T00:00:00Z', lastUsedAt: null, revokedAt: null, hiddenAt: null, issuedVia: 'portal' });

async function mount() {
  setStubPage('http://localhost/app/account/api-keys');
  const props = reactiveProps({
    data: {
      keys: [key('live'), key('other')], includeHidden: false, deleteTarget: null,
      form: await superValidate({}, zod4(createUserApiKeySchema), { errors: false }),
      revokeForm: await superValidate({}, zod4(revokeUserApiKeySchema), { errors: false }),
    } as Record<string, unknown>,
    form: null as unknown,
  });
  mounted = mountComponent(Page as never, props as never);
  await tick(2);
  return mounted.target;
}

const triggerOf = (root: HTMLElement, id: string) =>
  root.querySelector<HTMLButtonElement>(`[data-key-id="${id}"] button[aria-haspopup="menu"]`)!;
const revokeDialog = () => document.querySelector<HTMLElement>('[data-testid="revoke-confirm"]');
const cancelOf = (d: HTMLElement) => [...d.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Cancel')!;
const yesOf = (d: HTMLElement) => d.querySelector<HTMLButtonElement>('[data-testid="revoke-confirm-yes"]')!;

/** The real opener's path: focus the row's ⋯ trigger, open the menu, choose the item. */
async function openFromMenu(root: HTMLElement, item: 'Revoke' | 'Delete', testid: string) {
  const trigger = triggerOf(root, 'live');
  trigger.focus(); trigger.click(); await tick(2);
  const choice = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((x) => x.textContent?.trim() === item);
  expect(choice, `${item} offered`).toBeDefined();
  choice!.click(); await tick(3);
  const d = document.querySelector<HTMLElement>(`[data-testid="${testid}"]`)!;
  expect(d, `${item} dialog opened`).not.toBeNull();
  return d;
}
const openRevoke = (root: HTMLElement) => openFromMenu(root, 'Revoke', 'revoke-confirm');

function press(target: EventTarget, key: string, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  flushSync();
  return event;
}

describe('portal#2841: opening Revoke', () => {
  it('puts focus on Cancel', async () => {
    const root = await mount();
    const d = await openRevoke(root);
    expect(document.activeElement).toBe(cancelOf(d));
  });

  it('closing with Cancel returns focus to the row trigger', async () => {
    const root = await mount();
    const d = await openRevoke(root);
    cancelOf(d).click(); await tick(2);
    expect(revokeDialog()).toBeNull();
    expect(document.activeElement).toBe(triggerOf(root, 'live'));
  });
});

describe('portal#2841: Escape', () => {
  it('from inside the dialog closes it, returns focus to the trigger, and reaches no earlier window listener', async () => {
    const outer = vi.fn();
    window.addEventListener('keydown', outer);
    try {
      const root = await mount();
      const d = await openRevoke(root);
      const event = press(cancelOf(d), 'Escape'); await tick(2);
      expect(revokeDialog()).toBeNull();
      expect(document.activeElement).toBe(triggerOf(root, 'live'));
      expect(event.defaultPrevented).toBe(true);
      expect(outer).not.toHaveBeenCalled();
    } finally { window.removeEventListener('keydown', outer); }
  });

  it('with focus stranded on <body> still closes it, and reaches no earlier window listener', async () => {
    const outer = vi.fn();
    window.addEventListener('keydown', outer);
    try {
      const root = await mount();
      await openRevoke(root);
      (document.activeElement as HTMLElement).blur();
      expect(document.activeElement).toBe(document.body);
      press(document.body, 'Escape'); await tick(2);
      expect(revokeDialog()).toBeNull();
      expect(document.activeElement).toBe(triggerOf(root, 'live'));
      expect(outer).not.toHaveBeenCalled();
    } finally { window.removeEventListener('keydown', outer); }
  });

  it('control: an Escape that cancels an IME composition closes nothing', async () => {
    const root = await mount();
    const d = await openRevoke(root);
    press(cancelOf(d), 'Escape', { isComposing: true }); await tick(2);
    expect(revokeDialog()).not.toBeNull();
  });

  it('does not abandon a pending revoke, from inside or from <body>', async () => {
    const root = await mount();
    const d = await openRevoke(root);
    const pending = await submitEnhancedDeferred(d.querySelector('form')!); await tick(2);
    expect(yesOf(d).disabled, 'the submit is pending').toBe(true);
    press(cancelOf(d), 'Escape'); await tick(2);
    press(document.body, 'Escape'); await tick(2);
    expect(revokeDialog()).not.toBeNull();
    const refused = await superValidate({ _kind: 'revokeUserApiKey', id: 'live' }, zod4(revokeUserApiKeySchema));
    await pending.finish({ type: 'failure', status: 500, data: { form: refused } }); await tick(3);
    expect(yesOf(d).disabled).toBe(false);
    press(cancelOf(d), 'Escape'); await tick(2);
    expect(revokeDialog()).toBeNull();
  });

  it('works again after a transport failure ends the submit', async () => {
    const root = await mount();
    const d = await openRevoke(root);
    await submitEnhancedWithRawResult(d.querySelector('form')!, { type: 'error', status: 500, error: new Error('x') });
    await tick(3);
    expect(revokeDialog()).not.toBeNull();
    press(cancelOf(d), 'Escape'); await tick(2);
    expect(revokeDialog()).toBeNull();
  });
});

describe('portal#2841: focus stays inside', () => {
  it.each([
    ['revoke-confirm', 'Revoke'],
    ['delete-confirm', 'Delete'],
  ] as const)('%s: Tab wraps from the last control and Shift+Tab from the first', async (testid, item) => {
    const root = await mount();
    const d = await openFromMenu(root, item, testid);
    const [first, last] = [...d.querySelectorAll('button')];
    expect(d.querySelectorAll('button')).toHaveLength(2);
    last.focus();
    expect(press(last, 'Tab').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(first);
    expect(press(first, 'Tab', { shiftKey: true }).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(last);
  });

  it('focus moved to a control behind the dialog is brought back', async () => {
    const root = await mount();
    const d = await openRevoke(root);
    triggerOf(root, 'other').focus();
    expect(document.activeElement).toBe(cancelOf(d));
  });

  it('after close the trap is gone: a control behind can take focus and Escape is not consumed', async () => {
    const root = await mount();
    const d = await openRevoke(root);
    cancelOf(d).click(); await tick(2);
    triggerOf(root, 'other').focus();
    expect(document.activeElement).toBe(triggerOf(root, 'other'));
    expect(press(document.body, 'Escape').defaultPrevented).toBe(false);
  });
});

describe('portal#2841: what stays the same', () => {
  it('the revoke submit carries the chosen key', async () => {
    const root = await mount();
    const d = await openRevoke(root);
    const form = d.querySelector('form')!;
    expect(form.getAttribute('action')).toBe('?/revoke');
    const { cancelled, formData } = await submitEnhanced(form, true);
    expect(cancelled).toBe(false);
    expect(formData.get('id')).toBe('live');
  });

  it('a successful revoke closes the dialog', async () => {
    const root = await mount();
    const d = await openRevoke(root);
    const answered = await superValidate({ _kind: 'revokeUserApiKey', id: 'live' }, zod4(revokeUserApiKeySchema));
    await submitEnhancedWithResult(d.querySelector('form')!, { type: 'success', status: 200, data: { form: { ...answered, message: { type: 'success', text: 'API key revoked.' } } } });
    await tick(3);
    expect(revokeDialog()).toBeNull();
  });

  it('an older Hide/Unhide style focus reset to <body> leaves focus in the open dialog', async () => {
    const root = await mount();
    const d = await openRevoke(root);
    const had = document.body.getAttribute('tabindex');
    document.body.tabIndex = -1; document.body.focus();
    if (had === null) document.body.removeAttribute('tabindex'); else document.body.setAttribute('tabindex', had);
    await tick(2);
    expect(document.activeElement).toBe(cancelOf(d));
  });
});
