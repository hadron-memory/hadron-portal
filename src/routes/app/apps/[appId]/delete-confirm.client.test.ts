import { afterEach, expect, it, vi } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { setStubPage } from '$lib/test/stubs/app-stores';
import Page from './+page.svelte';
import { pageData } from './app-page.fixture';
vi.mock('$app/forms', async (importOriginal) => {
  const original = await importOriginal<typeof import('$app/forms')>();
  const { realKitEnhance } = await import('$lib/test/real-kit-forms');
  return { ...original, enhance: realKitEnhance() };
});
let mounted: Mounted<Record<string, unknown>> | undefined;
afterEach(() => { mounted?.unmount(); mounted = undefined; vi.restoreAllMocks(); });

it.each([['deleteApp', false], ['deleteApp', true], ['revokeKey', false], ['revokeKey', true]] as const)('%s confirmation %s controls request', async (action, accepted) => {
  const tab = action === 'deleteApp' ? 'settings' : 'client';
  setStubPage(`https://example.test/app/apps/a1?tab=${tab}`, { appId: 'a1' });
  const data = { ...await pageData(), initialTab: tab, appKeys: { kind: 'ok', keys: [{ id: 'k1', label: 'Key', keyPreview: 'hk_…', createdAt: '2026-10-01T00:00:00Z', lastUsedAt: null, revokedAt: null }] } };
  mounted = mountComponent(Page as never, { data, form: null } as never) as Mounted<Record<string, unknown>>;
  await tick(3);
  if (action === 'deleteApp') { mounted.target.querySelector<HTMLButtonElement>('#section-danger-zone-toggle')!.click(); await tick(2); }
  const form = mounted.target.querySelector<HTMLFormElement>(`#panel-${tab} form[action="?/${action}"]`)!;
  expect(form).not.toBeNull();
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(accepted);
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => {}));
  form.requestSubmit();
  await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  if (accepted) await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
  else { await new Promise((resolve) => setTimeout(resolve, 100)); expect(fetchSpy).not.toHaveBeenCalled(); }
});
