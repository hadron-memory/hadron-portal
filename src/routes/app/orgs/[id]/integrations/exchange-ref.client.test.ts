import { afterEach, expect, it } from 'vitest';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { setStubPage } from '$lib/test/stubs/app-stores';
import Page from './+page.svelte';
import { connectExchangeSchema, deleteExchangeConnectionSchema, githubAppCredentialsSchema, githubInstallationSchema, testExchangeConnectionSchema, unlinkGithubSchema } from './schema';

let mounted: Mounted<Record<string, unknown>> | undefined;
afterEach(() => { mounted?.unmount(); mounted = undefined; });

async function open(search: string): Promise<HTMLElement[]> {
  setStubPage(`https://example.test/app/orgs/o1/integrations${search}`, { id: 'o1' });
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
  return [...mounted.target.querySelectorAll<HTMLElement>('[role=alert]')].filter(a => a.textContent?.includes('Exchange error:'));
}

it('shows the reference on its own line inside the error alert', async () => {
  const [alert] = await open('?exchangeError=server_error&ref=abc-123');
  expect(alert).toBeTruthy();
  expect(alert.textContent).toContain('Exchange error: server_error');
  const line = alert.querySelector('[data-testid=exchange-reference]');
  expect(line?.textContent?.trim()).toBe('Reference: abc-123');
  expect(alert.querySelectorAll('a').length).toBe(0);
});

it('shows a 64-character token and a non-UUID token, not 65', async () => {
  const [ok] = await open('?exchangeError=x&ref=' + 'a'.repeat(64));
  expect(ok.textContent).toContain('Reference: ' + 'a'.repeat(64));
  mounted?.unmount();
  const [bad] = await open('?exchangeError=x&ref=' + 'a'.repeat(65));
  expect(bad.textContent).not.toContain('Reference');
  expect(mounted!.target.textContent).not.toContain('a'.repeat(65));
});

it.each([
  ['absent', '?exchangeError=x', []],
  ['empty', '?exchangeError=x&ref=', []],
  ['repeated', '?exchangeError=x&ref=aaa111&ref=bbb222', ['aaa111', 'bbb222']],
  ['wrong characters', '?exchangeError=x&ref=ab_cd', ['ab_cd']],
  ['markup', '?exchangeError=x&ref=%3Cb%3Ezzz%3C%2Fb%3E', ['zzz']],
])('adds nothing and echoes nothing: %s', async (_n, search, leaks: string[]) => {
  const [alert] = await open(search);
  expect(alert.textContent?.trim()).toBe('Exchange error: x');
  expect(alert.querySelector('[data-testid=exchange-reference]')).toBeNull();
  for (const value of leaks) expect(mounted!.target.textContent).not.toContain(value);
});

it('shows nothing for a plausible ref without exchangeError', async () => {
  await open('?ref=abc-123');
  expect(mounted!.target.textContent).not.toContain('abc-123');
  expect(mounted!.target.textContent).not.toContain('Reference:');
});
