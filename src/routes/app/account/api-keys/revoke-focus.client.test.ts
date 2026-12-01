// portal#2849: after a successful revoke the dialog's opener (the row's ⋯
// trigger) is gone, because a revoked row swaps it for ApiKeyVisibilityAction.
// Focus must land on a defined control, not <body>:
//   1. the revoked row's own ⋯ menu button, once the reloaded rows render it;
//   2. else the Show hidden keys checkbox;
//   3. a deliberate move made while the submit was pending is left alone.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { captureUnhandledRejections, mountComponent, tick } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { submitEnhancedDeferred } from '$lib/test/stubs/app-forms';
import { navigationHooks, resetNavigationCalls } from '$lib/test/stubs/app-navigation';
import { setStubPage } from '$lib/test/stubs/app-stores';
import Page from './+page.svelte';
import { createUserApiKeySchema, revokeUserApiKeySchema } from './schema';

// portal#2867: lets a test act in the gap between onUpdated and the deferred
// restore, by running a callback on the next `tick()` the page itself calls.
const tickHook = vi.hoisted(() => ({ fn: null as null | (() => void) }));
vi.mock('svelte', async (importOriginal) => {
  const actual = await importOriginal<typeof import('svelte')>();
  return { ...actual, tick: () => { if (tickHook.fn && new Error().stack?.includes('onUpdated')) { const f = tickHook.fn; tickHook.fn = null; f(); } return actual.tick(); } };
});

let mounted: ReturnType<typeof mountComponent> | undefined;
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this instanceof HTMLInputElement && this.type === 'hidden' ? 0 : 100;
  });
});
afterEach(() => { tickHook.fn = null; mounted?.unmount(); mounted = undefined; vi.restoreAllMocks(); resetNavigationCalls(); });

const key = (id: string, revokedAt: string | null = null) =>
  ({ id, keyPreview: `pv${id}`, label: `label-${id}`, createdAt: '2026-10-28T00:00:00Z', lastUsedAt: null, revokedAt, hiddenAt: null, issuedVia: 'portal' });

async function setup(beforeSubmit?: () => void) {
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
  const root = mounted.target;
  const trigger = root.querySelector<HTMLButtonElement>('[data-key-id="live"] button[aria-haspopup="menu"]')!;
  trigger.focus(); trigger.click(); await tick(2);
  [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((x) => x.textContent?.trim() === 'Revoke')!.click();
  await tick(3);
  const dialog = document.querySelector<HTMLElement>('[data-testid="revoke-confirm"]')!;
  expect(dialog, 'Revoke dialog opened').not.toBeNull();
  const submit = async () => { const p = await submitEnhancedDeferred(dialog.querySelector('form')!); await tick(2); return p; };
  beforeSubmit?.();
  const pending = await submit();
  const answered = await superValidate({ _kind: 'revokeUserApiKey', id: 'live' }, zod4(revokeUserApiKeySchema));
  const succeed = (p = pending) => p.finish({ type: 'success', status: 200, data: { form: { ...answered, message: { type: 'success', text: 'API key revoked.' } } } });
  // A transport failure: superforms hands it to onError.
  const fail = () => pending.finish({ type: 'error', status: 500, error: new Error('fetch died') } as never);
  const reload = (keys: unknown[]) => {
    navigationHooks.onInvalidateAll = async () => { props.data = { ...props.data, keys }; await tick(2); };
  };
  return { root, dialog, succeed, fail, submit, reload };
}

const menuOf = (root: HTMLElement, id: string) =>
  root.querySelector<HTMLButtonElement>(`[data-key-id="${id}"] button[aria-haspopup="menu"]`);
const showHidden = (root: HTMLElement) => root.querySelector<HTMLInputElement>('input[aria-describedby="key-visibility-help"]')!;

describe('portal#2849: focus after a successful revoke', () => {
  it('lands on the revoked row\'s ⋯ menu button once the reloaded rows render it', async () => {
    const { root, succeed, reload } = await setup();
    reload([key('live', '2026-10-29T00:00:00Z'), key('other')]);
    await succeed(); await tick(3);
    expect(document.querySelector('[data-testid="revoke-confirm"]')).toBeNull();
    expect(menuOf(root, 'live')).not.toBeNull();
    expect(document.activeElement).toBe(menuOf(root, 'live'));
  });

  it('lands on Show hidden keys when the revoked row is not rendered', async () => {
    const { root, succeed, reload } = await setup();
    reload([key('other')]);
    await succeed(); await tick(3);
    expect(menuOf(root, 'live')).toBeNull();
    expect(document.activeElement).toBe(showHidden(root));
  });

  it('control: a focus move made while the submit was pending is left in place', async () => {
    const { root, dialog, succeed, reload } = await setup();
    [...dialog.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Cancel')!.click(); await tick(2);
    // Outside the list: a row control would be re-rendered, and lose focus, when the rows reload.
    const elsewhere = root.querySelector<HTMLInputElement>('#label')!;
    elsewhere.focus();
    reload([key('live', '2026-10-29T00:00:00Z'), key('other')]);
    await succeed(); await tick(3);
    expect(document.activeElement).toBe(elsewhere);
  });
});

describe('portal#2867: the revoke focus watch', () => {
  it('does nothing once the page is destroyed before the deferred restore runs', async () => {
    const { succeed, reload } = await setup();
    // A matching element on whatever page is current by then.
    const stray = document.body.appendChild(document.createElement('div'));
    stray.dataset.keyId = 'live';
    stray.innerHTML = '<button aria-haspopup="menu">stray</button>';
    try {
      reload([key('live', '2026-10-29T00:00:00Z'), key('other')]);
      let fired = false;
      tickHook.fn = () => { fired = true; mounted!.unmount(); };
      await succeed(); await tick(3);
      expect(fired, 'the page reached its deferred restore').toBe(true);
      expect(document.activeElement).not.toBe(stray.querySelector('button'));
    } finally { stray.remove(); }
  });

  it('a failed revoke ends the watch: a later move is not remembered', async () => {
    const { root, dialog, succeed, fail, submit, reload } = await setup();
    await fail(); await tick(2);
    const elsewhere = root.querySelector<HTMLInputElement>('#label')!;
    elsewhere.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    reload([key('live', '2026-10-29T00:00:00Z'), key('other')]);
    expect(document.querySelector('[data-testid="revoke-confirm"]'), 'dialog stays open after a failure').toBe(dialog);
    await succeed(await submit()); await tick(3);
    expect(document.activeElement).toBe(menuOf(root, 'live'));
  });

  it('a deliberate move onto a control the reload removes lands on the revoked row', async () => {
    const { root, dialog, succeed, reload } = await setup();
    [...dialog.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Cancel')!.click(); await tick(2);
    menuOf(root, 'other')!.focus();
    reload([key('live', '2026-10-29T00:00:00Z')]);
    await succeed(); await tick(3);
    expect(menuOf(root, 'other')).toBeNull();
    expect(document.activeElement).toBe(menuOf(root, 'live'));
  });

  it('a deliberate move onto a control that cannot take focus falls back to the revoked row', async () => {
    const { root, dialog, succeed, reload } = await setup();
    [...dialog.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Cancel')!.click(); await tick(2);
    const elsewhere = root.querySelector<HTMLInputElement>('#label')!;
    elsewhere.focus();
    elsewhere.disabled = true;
    reload([key('live', '2026-10-29T00:00:00Z'), key('other')]);
    await succeed(); await tick(3);
    expect(elsewhere.isConnected).toBe(true);
    expect(document.activeElement).toBe(menuOf(root, 'live'));
  });

  it('with neither the row nor Show hidden keys to focus, nothing throws and focus stays on the body', async () => {
    const { root, succeed, reload } = await setup();
    reload([]);
    showHidden(root).remove();
    const errors = await captureUnhandledRejections(async () => { await succeed(); await tick(3); });
    expect(errors).toEqual([]);
    expect(document.activeElement).toBe(document.body);
  });

  describe('the focusin listener', () => {
    // The validation-cancelled submit has no test: the dialog opens only with a
    // non-empty id, so client validation cannot refuse a submit made from it.
    const watching = () => {
      const added = vi.spyOn(document, 'addEventListener');
      const removed = vi.spyOn(document, 'removeEventListener');
      return {
        // The focusin listeners added and not yet removed.
        live: () => added.mock.calls
          .filter(([type]) => type === 'focusin')
          .map(([, fn]) => fn)
          .filter((fn) => !removed.mock.calls.some(([t, f]) => t === 'focusin' && f === fn)),
      };
    };

    it('is removed after a success', async () => {
      let w!: ReturnType<typeof watching>;
      const { succeed, reload } = await setup(() => { w = watching(); });
      expect(w.live().length, 'watching while pending').toBe(1);
      reload([key('live', '2026-10-29T00:00:00Z'), key('other')]);
      await succeed(); await tick(3);
      expect(w.live()).toEqual([]);
    });

    it('is removed after an error', async () => {
      let w!: ReturnType<typeof watching>;
      const { fail } = await setup(() => { w = watching(); });
      expect(w.live().length).toBe(1);
      await fail(); await tick(2);
      expect(w.live()).toEqual([]);
    });
  });
});
