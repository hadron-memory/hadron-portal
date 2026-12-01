// portal#2849: after a successful revoke the dialog's opener (the row's ⋯
// trigger) is gone, because a revoked row swaps it for ApiKeyVisibilityAction.
// Focus must land on a defined control, not <body>:
//   1. the revoked row's own ⋯ menu button, once the reloaded rows render it;
//   2. else the Show hidden keys checkbox;
//   3. a deliberate move made while the submit was pending is left alone.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { submitEnhancedDeferred } from '$lib/test/stubs/app-forms';
import { navigationHooks, resetNavigationCalls } from '$lib/test/stubs/app-navigation';
import { setStubPage } from '$lib/test/stubs/app-stores';
import Page from './+page.svelte';
import { createUserApiKeySchema, revokeUserApiKeySchema } from './schema';

let mounted: ReturnType<typeof mountComponent> | undefined;
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this instanceof HTMLInputElement && this.type === 'hidden' ? 0 : 100;
  });
});
afterEach(() => { mounted?.unmount(); mounted = undefined; vi.restoreAllMocks(); resetNavigationCalls(); });

const key = (id: string, revokedAt: string | null = null) =>
  ({ id, keyPreview: `pv${id}`, label: `label-${id}`, createdAt: '2026-10-28T00:00:00Z', lastUsedAt: null, revokedAt, hiddenAt: null, issuedVia: 'portal' });

async function setup() {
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
  const pending = await submitEnhancedDeferred(dialog.querySelector('form')!); await tick(2);
  const answered = await superValidate({ _kind: 'revokeUserApiKey', id: 'live' }, zod4(revokeUserApiKeySchema));
  const succeed = () => pending.finish({ type: 'success', status: 200, data: { form: { ...answered, message: { type: 'success', text: 'API key revoked.' } } } });
  const reload = (keys: unknown[]) => {
    navigationHooks.onInvalidateAll = async () => { props.data = { ...props.data, keys }; await tick(2); };
  };
  return { root, dialog, succeed, reload };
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
