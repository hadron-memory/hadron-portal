import { afterEach, expect, it, vi } from 'vitest';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { setStubPage } from '$lib/test/stubs/app-stores';
import Page from './+page.svelte';
import { connectExchangeSchema, deleteExchangeConnectionSchema, githubAppCredentialsSchema, githubInstallationSchema, testExchangeConnectionSchema, unlinkGithubSchema } from './schema';

// Every label goes through t(): with t stubbed to print its id, a label that is still a literal shows its English.
vi.mock('$lib/i18n/t', async (importOriginal) => {
  const original = await importOriginal<typeof import('$lib/i18n/t')>();
  return { ...original, t: (id: string) => `[${id}]` };
});

let mounted: Mounted<Record<string, unknown>> | undefined;
afterEach(() => { mounted?.unmount(); mounted = undefined; });

it('routes the Exchange error and Reference labels through t() with stable ids', async () => {
  setStubPage('https://example.test/app/orgs/o1/integrations?exchangeError=server_error&ref=abc-123', { id: 'o1' });
  const [githubAppForm, githubInstallationForm, unlinkGithubForm, connectExchangeForm, testExchangeConnectionForm, deleteExchangeConnectionForm] = await Promise.all(
    [githubAppCredentialsSchema, githubInstallationSchema, unlinkGithubSchema, connectExchangeSchema, testExchangeConnectionSchema, deleteExchangeConnectionSchema]
      .map(schema => superValidate(zod4(schema as never), { errors: false })),
  );
  const org = { id: 'o1', name: 'Acme', urn: 'hrn:org:acme.com', members: [], githubAppId: null, githubInstallationId: null, exchangeConnections: [] };
  mounted = mountComponent(Page as never, {
    data: { org, currentUserId: 'u1', configs: [], configsError: null, githubAppForm, githubInstallationForm, unlinkGithubForm, connectExchangeForm, testExchangeConnectionForm, deleteExchangeConnectionForm },
    form: null,
  } as never) as Mounted<Record<string, unknown>>;
  await tick(3);
  const alert = [...mounted.target.querySelectorAll<HTMLElement>('[role=alert]')].find(a => a.textContent?.includes('server_error'));
  expect(alert?.textContent).toContain('[form.org-exchange.error-label] server_error');
  expect(alert?.querySelector('[data-testid=exchange-reference]')?.textContent?.trim()).toBe('[form.org-exchange.reference-label] abc-123');
  expect(alert?.textContent).not.toContain('Exchange error:');
  expect(alert?.textContent).not.toContain('Reference:');
});
