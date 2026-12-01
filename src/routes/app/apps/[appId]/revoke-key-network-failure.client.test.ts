/**
 * portal#2890: a revoke-key POST that gets no answer shows that the key may or may not have been revoked, and
 * leaves Revoke usable. Both entry points submit through Kit's real `enhance`: the inline Client card, whose
 * form confirms in superforms' `onSubmit`, and the keys table, whose row menu confirms and then submits the one
 * hidden form. A dropped request says nothing about what the server did, so the page claims neither state.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { message, superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { isActionFailure } from '@sveltejs/kit';
import { revokeAppKeySchema } from './schema';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { setStubPage } from '$lib/test/stubs/app-stores';
import { resetKitAppliedResults } from '$lib/test/stubs/app-forms';
import { navigationCalls, resetNavigationCalls } from '$lib/test/stubs/app-navigation';
import { announcedAlertText } from '$lib/test/announcedAlertText';
import Page from './+page.svelte';
import { pageData } from './app-page.fixture';

vi.mock('$app/forms', async (importOriginal) => {
  const original = await importOriginal<typeof import('$app/forms')>();
  const { realKitEnhance } = await import('$lib/test/real-kit-forms');
  return { ...original, enhance: realKitEnhance() };
});

const UNCERTAIN = /may or may not have been revoked/i;

let mounted: Mounted<Record<string, unknown>> | undefined;
beforeEach(() => resetNavigationCalls());
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  resetKitAppliedResults();
  vi.restoreAllMocks();
});

const key = (id: string, label: string) => ({
  id, label, keyPreview: 'hk_…', createdAt: '2026-10-01T00:00:00Z', lastUsedAt: null, revokedAt: null,
});

type Entry = 'inline' | 'table';

async function mountEntry(entry: Entry) {
  const tab = entry === 'inline' ? 'client' : 'settings';
  setStubPage(`https://example.test/app/apps/a1?tab=${tab}`, { appId: 'a1' });
  const data = { ...await pageData(), initialTab: tab, appKeys: { kind: 'ok', keys: [key('k1', 'Key')] } };
  const props = reactiveProps({ data, form: null });
  mounted = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  await tick(3);
  if (entry === 'table') {
    mounted.target.querySelector<HTMLButtonElement>('#section-keys-toggle')!.click();
    await tick(3);
  }
  const target = mounted.target;

  /** Choose Revoke as a reader does: the card's button, or the row menu's item. */
  async function chooseRevoke() {
    if (entry === 'inline') {
      inlineButton().click();
    } else {
      target.querySelector<HTMLButtonElement>('button[aria-label^="Actions for key"]')!.click();
      await tick(3);
      const item = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
        .find((button) => button.textContent?.trim() === 'Revoke');
      expect(item).toBeDefined();
      item!.click();
    }
    await tick(3);
  }
  const inlineButton = () => target.querySelector<HTMLButtonElement>('#panel-client form[action="?/revokeKey"] [type=submit]')!;
  /**
   * Revoke is not wedged. The card's button is enabled again. The table's menu item is never disabled, but
   * choosing it while the form still reads as submitting returns before asking, so the question is the sign.
   * Call it last: on the table it asks once more, and declines.
   */
  async function expectUsable() {
    if (entry === 'inline') {
      await vi.waitFor(() => expect(inlineButton().disabled).toBe(false));
      return;
    }
    const confirm = vi.mocked(window.confirm);
    const asked = confirm.mock.calls.length;
    confirm.mockReturnValueOnce(false);
    await chooseRevoke();
    expect(confirm).toHaveBeenCalledTimes(asked + 1);
  }
  return { target, props, chooseRevoke, expectUsable, inlineButton };
}

const sentKeyIds = (calls: Array<[unknown, RequestInit?]>) =>
  calls.map(([url, init]) => {
    expect(String(url)).toContain('?/revokeKey');
    return (init?.body as URLSearchParams).get('keyId');
  });

const dropped = () => Promise.reject(new TypeError('Failed to fetch'));

/** The response Kit's server sends for what the real action returns: `message()` with or without a status. */
async function answered(text: { type: 'success' | 'error'; text: string }, status?: number) {
  const form = await superValidate({ _kind: 'revokeKey', keyId: 'k1' }, zod4(revokeAppKeySchema));
  const returned = message(form, text, status ? { status: status as 403 } : undefined) as unknown;
  const body = isActionFailure(returned)
    ? { type: 'failure', status: returned.status, data: returned.data }
    : { type: 'success', status: 200, data: returned };
  const { stringify } = await import('$lib/test/real-kit-forms').then((m) => m.kitDevalue());
  return new Response(JSON.stringify({ ...body, data: stringify(body.data) }), { status: 200 });
}

for (const entry of ['inline', 'table'] as const) {
  it(`${entry}: a dropped revoke says the outcome is unknown, asks for a reload and leaves Revoke usable`, async () => {
    const page = await mountEntry(entry);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(dropped);
    await page.chooseRevoke();
    await vi.waitFor(() => expect(announcedAlertText(page.target) ?? '').toMatch(UNCERTAIN));
    const shown = announcedAlertText(page.target)!;
    expect(shown).toMatch(/reload the page/i);
    expect(shown).not.toMatch(/failed to fetch|still (active|live)|was not revoked|key revoked/i);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(sentKeyIds(fetchSpy.mock.calls as never)).toEqual(['k1']);
    await page.expectUsable();
  });

  // An `error` result is not a refusal: the action answers every refusal with `message()`, so this is a throw
  // outside its catch, or something between the browser and the action. Either may follow a committed revoke.
  it.each([
    ['a serialized action error', JSON.stringify({ type: 'error', error: { message: 'Internal Error' } }), 500],
    ['an HTML error page', '<!doctype html><title>524: a timeout occurred</title>', 524],
  ])(`${entry}: %s is an unknown outcome too, in the page's own words`, async (_name, body, status) => {
    const page = await mountEntry(entry);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(body, { status }));
    await page.chooseRevoke();
    await vi.waitFor(() => expect(announcedAlertText(page.target) ?? '').toMatch(UNCERTAIN));
    expect(page.target.textContent).not.toMatch(/internal error|timeout occurred|unexpected token/i);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(sentKeyIds(fetchSpy.mock.calls as never)).toEqual(['k1']);
    await page.expectUsable();
  });

  it(`${entry}: after a dropped revoke, a second confirmed revoke sends exactly one request for the same key`, async () => {
    const page = await mountEntry(entry);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementationOnce(dropped).mockImplementation(() => new Promise(() => {}));
    await page.chooseRevoke();
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
    await tick(5);
    await page.chooseRevoke();
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(2));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(sentKeyIds(fetchSpy.mock.calls as never)).toEqual(['k1', 'k1']);
    // The earlier attempt's message does not stand beside the one now in flight, so a second failure is announced.
    expect(page.target.textContent).not.toMatch(UNCERTAIN);
  });

  it(`${entry}: declining the retry keeps the unknown-outcome message and sends nothing`, async () => {
    const page = await mountEntry(entry);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(dropped);
    await page.chooseRevoke();
    await vi.waitFor(() => expect(announcedAlertText(page.target) ?? '').toMatch(UNCERTAIN));
    await tick(5);
    confirm.mockReturnValue(false);
    await page.chooseRevoke();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(announcedAlertText(page.target) ?? '').toMatch(UNCERTAIN);
  });

  it(`${entry}: control: a successful revoke reports success and refreshes, with no uncertainty`, async () => {
    const page = await mountEntry(entry);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const response = await answered({ type: 'success', text: 'Key revoked.' });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(response);
    await page.chooseRevoke();
    await vi.waitFor(() => expect(page.target.querySelector('[data-testid="app-success-status"]')!.textContent).toContain('Key revoked.'));
    expect(page.target.textContent).not.toMatch(UNCERTAIN);
    expect(navigationCalls.some((call) => call.fn === 'invalidateAll')).toBe(true);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(sentKeyIds(fetchSpy.mock.calls as never)).toEqual(['k1']);
    await page.expectUsable();
  });

  it(`${entry}: control: a server refusal shows the server's own sentence, with no uncertainty`, async () => {
    const page = await mountEntry(entry);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const response = await answered({ type: 'error', text: 'You cannot revoke this key.' }, 403);
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(response);
    await page.chooseRevoke();
    await vi.waitFor(() => expect(announcedAlertText(page.target)).toBe('You cannot revoke this key.'));
    expect(page.target.textContent).not.toMatch(UNCERTAIN);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(sentKeyIds(fetchSpy.mock.calls as never)).toEqual(['k1']);
    await page.expectUsable();
  });

  it(`${entry}: a drop that lands after the reader moved to another App says nothing there`, async () => {
    const page = await mountEntry(entry);
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    let drop!: (reason: Error) => void;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise((_, reject) => (drop = reject)));
    await page.chooseRevoke();
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
    page.props.data = { ...page.props.data, app: { ...page.props.data.app, id: 'a2' } };
    await tick(3);
    drop(new TypeError('Failed to fetch'));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(page.target.textContent).not.toMatch(UNCERTAIN);
  });

  it(`${entry}: the unknown-outcome message does not follow the reader to another App`, async () => {
    const page = await mountEntry(entry);
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    vi.spyOn(globalThis, 'fetch').mockImplementation(dropped);
    await page.chooseRevoke();
    await vi.waitFor(() => expect(announcedAlertText(page.target) ?? '').toMatch(UNCERTAIN));
    page.props.data = { ...page.props.data, app: { ...page.props.data.app, id: 'a2' } };
    await tick(3);
    expect(page.target.textContent).not.toMatch(UNCERTAIN);
  });
}
