import { afterEach, expect, it, vi } from 'vitest';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { setStubPage } from '$lib/test/stubs/app-stores';
import Page from './+page.svelte';
import { connectExchangeSchema, deleteExchangeConnectionSchema, githubAppCredentialsSchema, githubInstallationSchema, testExchangeConnectionSchema, unlinkGithubSchema } from './schema';

vi.mock('$app/forms', async (importOriginal) => {
  const original = await importOriginal<typeof import('$app/forms')>();
  const { realKitEnhance } = await import('$lib/test/real-kit-forms');
  return { ...original, enhance: realKitEnhance() };
});
let mounted: Mounted<Record<string, unknown>> | undefined;
afterEach(() => { mounted?.unmount(); mounted = undefined; vi.restoreAllMocks(); });

it.each([['unlinkGithub', false], ['unlinkGithub', true], ['deleteExchangeConnection', false], ['deleteExchangeConnection', true]] as const)('%s confirmation %s controls request', async (action, accepted) => {
  setStubPage('https://example.test/app/orgs/o1/integrations', { id: 'o1' });
  const [githubAppForm, githubInstallationForm, unlinkGithubForm, connectExchangeForm, testExchangeConnectionForm, deleteExchangeConnectionForm] = await Promise.all(
    [githubAppCredentialsSchema, githubInstallationSchema, unlinkGithubSchema, connectExchangeSchema, testExchangeConnectionSchema, deleteExchangeConnectionSchema].map(schema => superValidate(zod4(schema as never), { errors: false })),
  );
  mounted = mountComponent(Page as never, { data: { org: { id: 'o1', name: 'Acme', urn: 'hrn:org:acme.com', members: [], githubAppId: '123', githubInstallationId: 456, exchangeConnections: [{ id: 'ex1', displayName: 'Exchange', mailboxEmail: 'synthetic@example.invalid', syncStatus: 'OK' }] }, currentUserId: 'u1', configs: [], configsError: null, githubAppForm, githubInstallationForm, unlinkGithubForm, connectExchangeForm, testExchangeConnectionForm, deleteExchangeConnectionForm }, form: null } as never) as Mounted<Record<string, unknown>>;
  await tick(3);
  const form = mounted.target.querySelector<HTMLFormElement>(`form[action="?/${action}"]`)!;
  expect(form).not.toBeNull();
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(accepted);
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => {}));
  form.requestSubmit();
  await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  if (accepted) await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
  else { await new Promise((resolve) => setTimeout(resolve, 100)); expect(fetchSpy).not.toHaveBeenCalled(); }
});
