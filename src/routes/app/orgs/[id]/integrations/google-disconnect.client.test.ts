import { afterEach, expect, it, vi } from 'vitest';
import { get, type Readable } from 'svelte/store';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { setStubPage } from '$lib/test/stubs/app-stores';
import Page from './+page.svelte';
import { connectExchangeSchema, deleteExchangeConnectionSchema, githubAppCredentialsSchema, githubInstallationSchema, testExchangeConnectionSchema, unlinkGithubSchema } from './schema';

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

it.each([true, false])('turning a Google toggle off asks about that service and address (accepted: %s)', async (accepted) => {
  setStubPage('https://example.test/app/orgs/o1/integrations', { id: 'o1' });
  const [githubAppForm, githubInstallationForm, unlinkGithubForm, connectExchangeForm, testExchangeConnectionForm, deleteExchangeConnectionForm] = await Promise.all(
    [githubAppCredentialsSchema, githubInstallationSchema, unlinkGithubSchema,
      connectExchangeSchema, testExchangeConnectionSchema, deleteExchangeConnectionSchema]
      .map(schema => superValidate(zod4(schema as never), { errors: false })),
  );
  const org = {
    id: 'o1', name: 'Acme', urn: 'hrn:org:acme.com', members: [],
    exchangeConnections: [
      { id: 'g1', organizationId: 'o1', userId: 'u1', provider: 'gmail', displayName: null, mailboxEmail: 'ada@example.com', syncStatus: 'OK' },
      { id: 'ms1', organizationId: 'o1', userId: 'u1', provider: 'ms-exchange', displayName: 'Exchange', mailboxEmail: 'ms@example.com', syncStatus: 'OK' },
    ],
  };
  mounted = mountComponent(Page as never, {
    data: { org, currentUserId: 'u1', configs: [], configsError: null, githubAppForm,
      githubInstallationForm, unlinkGithubForm, connectExchangeForm, testExchangeConnectionForm, deleteExchangeConnectionForm },
    form: null,
  } as never) as Mounted<Record<string, unknown>>;
  await tick(3);
  const toggle = mounted.target.querySelector<HTMLButtonElement>('[data-testid="google-toggle"][data-connected="true"]')!;
  expect(toggle).not.toBeNull();
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(accepted);
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => {}));
  toggle.click();
  await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  expect(confirm).toHaveBeenCalledWith('Disconnect Gmail for ada@example.com?');
  if (accepted) {
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
    expect(String(fetchSpy.mock.calls[0][0])).toContain('?/deleteExchangeConnection');
    expect((fetchSpy.mock.calls[0][1]?.body as URLSearchParams).get('connectionId')).toBe('g1');
  } else {
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(fetchSpy).not.toHaveBeenCalled();
  }
});
