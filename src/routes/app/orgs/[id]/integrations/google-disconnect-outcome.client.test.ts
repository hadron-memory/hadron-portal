/**
 * portal#3028 item 2 — a Google disconnect reports inside the hub and leaves the page where it was. The page
 * banner and its scroll-to-top belong to the Microsoft cards; a Microsoft delete keeps both.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { message, superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { navigationCalls, resetNavigationCalls } from '$lib/test/stubs/app-navigation';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { actionResultOf, submitEnhanced, submitEnhancedWithRawResult, submitEnhancedWithResult } from '$lib/test/stubs/app-forms';
import { setStubPage } from '$lib/test/stubs/app-stores';
import Page from './+page.svelte';
import { connectExchangeSchema, deleteExchangeConnectionSchema, githubAppCredentialsSchema, githubInstallationSchema, testExchangeConnectionSchema, unlinkGithubSchema } from './schema';


let mounted: Mounted<Record<string, unknown>> | undefined;
let props: { data: unknown; form: unknown };
let scrollTo: ReturnType<typeof vi.fn>;
const noNavigation = (e: Event) => e.preventDefault();
beforeEach(() => { resetNavigationCalls(); scrollTo = vi.fn(); vi.spyOn(window, 'scrollTo').mockImplementation(scrollTo as never); document.addEventListener('submit', noNavigation, true); });
afterEach(() => { document.removeEventListener('submit', noNavigation, true); mounted?.unmount(); mounted = undefined; vi.restoreAllMocks(); });

async function mountPage() {
  setStubPage('https://example.test/app/orgs/o1/integrations', { id: 'o1' });
  const [githubAppForm, githubInstallationForm, unlinkGithubForm, connectExchangeForm, testExchangeConnectionForm, deleteExchangeConnectionForm] = await Promise.all(
    [githubAppCredentialsSchema, githubInstallationSchema, unlinkGithubSchema, connectExchangeSchema, testExchangeConnectionSchema, deleteExchangeConnectionSchema]
      .map((schema) => superValidate(zod4(schema as never), { errors: false, ...(schema === deleteExchangeConnectionSchema ? { id: 'deleteExchangeConnection' } : {}) })),
  );
  const org = {
    id: 'o1', name: 'Acme', urn: 'hrn:org:acme.com', members: [],
    exchangeConnections: [
      { id: 'g1', organizationId: 'o1', userId: 'u1', provider: 'gmail', displayName: null, mailboxEmail: 'ada@example.com', syncStatus: 'OK' },
      { id: 'ms1', organizationId: 'o1', userId: 'u1', provider: 'ms-exchange', displayName: 'Exchange', mailboxEmail: 'ms@example.com', syncStatus: 'OK' },
    ],
  };
  props = reactiveProps({
    data: { org, currentUserId: 'u1', configs: [], configsError: null, githubAppForm, githubInstallationForm, unlinkGithubForm, connectExchangeForm, testExchangeConnectionForm, deleteExchangeConnectionForm } as unknown,
    form: null as unknown,
  });
  mounted = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  await tick(3);
  return mounted.target;
}

/** What the real `deleteExchangeConnection` returns, as Kit hands it to superforms. */
async function answered(text: { type: 'success' | 'error'; text: string; unconfirmed?: true }, connectionId: string, status?: number) {
  const posted = new FormData();
  posted.set('_kind', 'deleteExchangeConnection');
  posted.set('connectionId', connectionId);
  const form = await superValidate(posted, zod4(deleteExchangeConnectionSchema as never), { id: 'deleteExchangeConnection' });
  return actionResultOf(message(form, text, status ? { status: status as 403 } : undefined) as never);
}
const hubOf = (root: HTMLElement) => root.querySelector<HTMLElement>('[data-testid="google-connect-hub"]')!;
const outside = (root: HTMLElement) => { const clone = root.cloneNode(true) as HTMLElement; clone.querySelector('[data-testid="google-connect-hub"]')?.remove(); return clone.textContent ?? ''; };
const googleForm = (root: HTMLElement) => root.querySelector<HTMLFormElement>('form[hidden][action="?/deleteExchangeConnection"]')!;

/** Turn the Gmail switch off, confirm, and let the server answer. */
async function disconnectGoogle(root: HTMLElement, answer: Awaited<ReturnType<typeof answered>>) {
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  root.querySelector<HTMLButtonElement>('[data-testid="google-toggle"][data-connected="true"]')!.click();
  await tick(4);
  await submitEnhancedWithResult(googleForm(root), answer);
  props.form = answer.data; // Kit applies the action result as the page's `form`
  await tick(6);
}

it('reports a Google disconnect in the hub, with no page banner and no scroll to the top', async () => {
  const root = await mountPage();
  await disconnectGoogle(root, await answered({ type: 'success', text: 'Connection removed.' }, 'g1'));
  expect(hubOf(root).textContent).toContain('Gmail for ada@example.com disconnected.');
  expect(outside(root)).not.toContain('Connection removed.');
  expect(scrollTo).not.toHaveBeenCalled();
});

it('shows a refused Google disconnect once, as an alert in the hub', async () => {
  const root = await mountPage();
  await disconnectGoogle(root, await answered({ type: 'error', text: 'Not allowed.' }, 'g1', 403));
  expect(hubOf(root).textContent).toContain('Gmail for ada@example.com could not be disconnected. Try again.');
  // QA F2: a refused disconnect leaves a stale row, so the rows are read again.
  expect(navigationCalls.some((c) => c.fn === 'invalidateAll')).toBe(true);
  expect(root.textContent!.split('Not allowed.').length - 1).toBe(0);
  expect([...root.querySelectorAll('[role="alert"]')].filter((el) => !hubOf(root).contains(el) && el.textContent?.trim())).toHaveLength(0);
  expect(scrollTo).not.toHaveBeenCalled();
});

it('still reports a Microsoft delete in the page banner, and scrolls to it', async () => {
  const root = await mountPage();
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  const msForm = [...root.querySelectorAll<HTMLFormElement>('form[action="?/deleteExchangeConnection"]:not([hidden])')][0];
  const answer = await answered({ type: 'success', text: 'Connection removed.' }, 'ms1');
  await submitEnhancedWithResult(msForm, answer);
  props.form = answer.data;
  await tick(6);
  expect(outside(root)).toContain('Connection removed.');
  expect(hubOf(root).textContent).not.toContain('disconnected');
  expect(scrollTo).toHaveBeenCalled();
});

// blind F1: a request that gets no answer may have succeeded, so the hub must not say it failed.
it('says an unanswered Google disconnect may or may not have gone through, not that it failed', async () => {
  const root = await mountPage();
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  root.querySelector<HTMLButtonElement>('[data-testid="google-toggle"][data-connected="true"]')!.click();
  await tick(4);
  await submitEnhancedWithRawResult(googleForm(root), { type: 'error', error: new Error('Failed to fetch') });
  await tick(6);
  const text = hubOf(root).textContent!;
  expect(text).toContain('may or may not be disconnected');
  expect(text).toContain('We got no answer about Gmail for ada@example.com, so it may or may not be disconnected. Reload the page to check before trying again.');
  expect(navigationCalls.some((c) => c.fn === 'invalidateAll')).toBe(true);
  expect(text).not.toContain('could not be disconnected');
  expect(scrollTo).not.toHaveBeenCalled();
});

// security F1: both kinds of delete share one form, so a Microsoft delete may not start while a Google one runs.
it('refuses a Microsoft delete while a Google disconnect is in flight', async () => {
  const root = await mountPage();
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  root.querySelector<HTMLButtonElement>('[data-testid="google-toggle"][data-connected="true"]')!.click();
  await tick(4);
  const msForm = root.querySelector<HTMLFormElement>('form[action="?/deleteExchangeConnection"]:not([hidden])')!;
  expect((await submitEnhanced(msForm)).cancelled).toBe(true);
  // delta F1/F2: no question about a delete that is dropped, and declining it must not settle the Google flow.
  expect(confirm).not.toHaveBeenCalled();
  const again = root.querySelector<HTMLButtonElement>('[data-testid="google-toggle"][data-connected="true"]')!;
  again.click();
  await tick(4);
  expect(hubOf(root).querySelector('[aria-busy="true"]')).not.toBeNull();
});

// local delta F1: the server itself lost the upstream answer and says so; the hub carries that, not "could not".
it('shows an unconfirmed answer from the server as unconfirmed, not as a definite failure', async () => {
  const root = await mountPage();
  await disconnectGoogle(root, await answered({ type: 'error', text: 'unsure', unconfirmed: true }, 'g1', 500));
  const text = hubOf(root).textContent!;
  expect(text).toContain('may or may not be disconnected');
  expect(text).not.toContain('could not be disconnected');
});
