import { afterEach, expect, it, vi } from 'vitest';
import { get, type Readable } from 'svelte/store';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { revokeAppKeySchema } from './schema';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { setStubPage } from '$lib/test/stubs/app-stores';
import Page from './+page.svelte';
import { pageData } from './app-page.fixture';
const stores = vi.hoisted(() => new Map<string, Readable<Record<string, string>>>());
vi.mock('sveltekit-superforms', async (importOriginal) => {
  const original = await importOriginal<typeof import('sveltekit-superforms')>();
  return { ...original, superForm: (...args: unknown[]) => {
    const form = (original.superForm as (...params: unknown[]) => { form: Readable<Record<string, string>> })(...args);
    const kind = get(form.form)._kind;
    if (kind) stores.set(kind, form.form);
    return form;
  } };
});
vi.mock('$app/forms', async (importOriginal) => {
  const original = await importOriginal<typeof import('$app/forms')>();
  const { realKitEnhance } = await import('$lib/test/real-kit-forms');
  return { ...original, enhance: realKitEnhance() };
});
let mounted: Mounted<Record<string, unknown>> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  stores.clear();
  vi.restoreAllMocks();
});

it.each([['deleteApp', false], ['deleteApp', true], ['revokeKey', false], ['revokeKey', true]] as const)('%s confirmation %s controls request', async (action, accepted) => {
  const tab = action === 'deleteApp' ? 'settings' : 'client';
  setStubPage(`https://example.test/app/apps/a1?tab=${tab}`, { appId: 'a1' });
  const data = {
    ...await pageData(), initialTab: tab,
    appKeys: { kind: 'ok', keys: [{ id: 'k1', label: 'Key', keyPreview: 'hk_…',
      createdAt: '2026-10-01T00:00:00Z', lastUsedAt: null, revokedAt: null }] },
  };
  if (action === 'revokeKey') data.revokeKeyForm = await superValidate({ _kind: 'revokeKey', keyId: 'stale' }, zod4(revokeAppKeySchema));
  mounted = mountComponent(Page as never, { data, form: null } as never) as Mounted<Record<string, unknown>>;
  await tick(3);
  if (action === 'deleteApp') { mounted.target.querySelector<HTMLButtonElement>('#section-danger-zone-toggle')!.click(); await tick(2); }
  const form = mounted.target.querySelector<HTMLFormElement>(`#panel-${tab} form[action="?/${action}"]`)!;
  expect(form).not.toBeNull();
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(accepted);
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => {}));
  form.requestSubmit();
  await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  if (accepted) {
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
    if (action === 'revokeKey') {
      expect((fetchSpy.mock.calls[0][1]?.body as URLSearchParams).get('keyId')).toBe('k1');
      expect(get(stores.get('revokeKey')!).keyId).toBe('k1');
      expect(confirm).toHaveBeenCalledWith('Revoke key "Key"? It will stop working immediately.');
    }
  }
  else {
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(fetchSpy).not.toHaveBeenCalled();
    if (action === 'revokeKey') expect(get(stores.get('revokeKey')!).keyId).toBe('');
    await vi.waitFor(() => expect(form.querySelector<HTMLButtonElement>('[type=submit]')!.disabled).toBe(false));
    confirm.mockReturnValue(true);
    form.requestSubmit();
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
    expect(String(fetchSpy.mock.calls[0][0])).toContain(`?/${action}`);
    if (action === 'revokeKey') expect((fetchSpy.mock.calls[0][1]?.body as URLSearchParams).get('keyId')).toBe('k1');
  }
});

it('the table revoke keeps its existing single confirmation and submits the selected key', async () => {
  setStubPage('https://example.test/app/apps/a1?tab=settings', { appId: 'a1' });
  const data = { ...await pageData(), initialTab: 'settings', appKeys: { kind: 'ok', keys: [{ id: 'k1', label: 'Key', keyPreview: 'hk_…', createdAt: '2026-10-01T00:00:00Z', lastUsedAt: null, revokedAt: null }] } };
  mounted = mountComponent(Page as never, { data, form: null } as never) as Mounted<Record<string, unknown>>;
  await tick(3);
  mounted.target.querySelector<HTMLButtonElement>('#section-keys-toggle')!.click();
  await tick(3);
  mounted.target.querySelector<HTMLButtonElement>('button[aria-label^="Actions for key"]')!.click();
  await tick(3);
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => {}));
  const item = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((button) => button.textContent?.trim() === 'Revoke');
  expect(item).toBeDefined();
  item!.click();
  await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
  expect(confirm).toHaveBeenCalledTimes(1);
  expect((fetchSpy.mock.calls[0][1]?.body as URLSearchParams).get('keyId')).toBe('k1');
});

it('an inline revoke without the display-label attribute still requires confirmation', async () => {
  setStubPage('https://example.test/app/apps/a1?tab=client', { appId: 'a1' });
  const data = { ...await pageData(), revokeKeyForm: await superValidate({ _kind: 'revokeKey', keyId: 'stale' }, zod4(revokeAppKeySchema)), initialTab: 'client', appKeys: { kind: 'ok', keys: [{ id: 'k1', label: 'Key', keyPreview: 'hk_…', createdAt: '2026-10-01T00:00:00Z', lastUsedAt: null, revokedAt: null }] } };
  mounted = mountComponent(Page as never, { data, form: null } as never) as Mounted<Record<string, unknown>>;
  await tick(3);
  const form = mounted.target.querySelector<HTMLFormElement>('#panel-client form[action="?/revokeKey"]')!;
  expect(form).not.toBeNull();
  form.removeAttribute('data-confirm-key-label');
  expect(get(stores.get('revokeKey')!).keyId).toBe('stale');
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => {}));
  form.requestSubmit();
  await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  expect(confirm).toHaveBeenCalledWith('Revoke key "Unnamed key"? It will stop working immediately.');
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(fetchSpy).not.toHaveBeenCalled();
  expect(get(stores.get('revokeKey')!).keyId).toBe('');
  await vi.waitFor(() => expect(form.querySelector<HTMLButtonElement>('[type=submit]')!.disabled).toBe(false));
  confirm.mockReturnValue(true);
  form.requestSubmit();
  await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
  expect(String(fetchSpy.mock.calls[0][0])).toContain('?/revokeKey');
  expect((fetchSpy.mock.calls[0][1]?.body as URLSearchParams).get('keyId')).toBe('k1');
  expect(get(stores.get('revokeKey')!).keyId).toBe('k1');
});
