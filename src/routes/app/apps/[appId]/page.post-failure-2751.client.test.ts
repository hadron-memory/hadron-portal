/**
 * portal#2751 slice 15: every App-page form that kept superforms' default `onError` now names the shared one. A POST that
 * gets no answer shows that form's own unknown-outcome copy (a create sends the person to check first; a change may be
 * repeated), never the transport text, and leaves the form able to submit again.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { setStubPage } from '$lib/test/stubs/app-stores';
import { beginEnhanced, submitEnhanced, submitEnhancedWithResult, resetKitAppliedResults } from '$lib/test/stubs/app-forms';
import { resetNavigationCalls } from '$lib/test/stubs/app-navigation';
import { rowMenuItems } from '$lib/test/rowMenu';
import Page from './+page.svelte';
import { pageData } from './app-page.fixture';

const networkFailure = () => ({ type: 'error', status: 500, error: new TypeError('Failed to fetch') }) as never;

let mounted: Mounted<Record<string, unknown>> | undefined;
beforeEach(() => resetNavigationCalls());
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  resetKitAppliedResults();
  vi.restoreAllMocks();
});

let props: { data: Record<string, unknown> } | undefined;

async function mountPage(tab: string, over: Record<string, unknown> = {}) {
  setStubPage(`https://example.test/app/apps/a1?tab=${tab}`, { appId: 'a1' });
  const base = await pageData();
  const agent = { id: 'ag1', urn: 'hrn:agent:acme.com:one', name: 'One', personaRole: 'coordinator' };
  const data = {
    ...base,
    initialTab: tab,
    app: { ...base.app, agentId: 'ag1', agent, agents: [agent], agentTools: ['CLAUDE_CODE'] },
    availableAgents: [{ id: 'ag2', urn: 'hrn:agent:acme.com:two', name: 'Two' }],
    appKeys: { kind: 'ok', keys: [] },
    ...over,
  };
  props = reactiveProps({ data, form: null }) as never;
  mounted = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  await tick(3);
  return mounted.target;
}

/** Unfold a settings section the way a reader does, when it is not already open. */
async function unfold(target: HTMLElement, section: string) {
  const toggle = target.querySelector<HTMLButtonElement>(`#section-${section}-toggle`);
  if (toggle && toggle.getAttribute('aria-expanded') !== 'true') toggle.click();
  await tick(3);
}

const FORMS: ReadonlyArray<readonly [string, string, RegExp, string, (t: HTMLElement) => Promise<void>]> = [
  ['settings save', '?/update', /couldn.t confirm that the settings were saved/i, 'settings', async (t) => {
    await unfold(t, 'app');
    [...t.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Edit')?.click();
    await tick(3);
  }],
  ['agent link', '/addAgent', /check this App.s Agents before you try again/i, 'settings', (t) => unfold(t, 'agents')],
  ['agent unlink', '/removeAgent', /couldn.t confirm that the Agent was unlinked/i, 'settings', (t) => unfold(t, 'agents')],
  ['agent tools', '?/updateAgentTools', /couldn.t confirm that the plugins were saved/i, 'client', async () => {}],
  ['key create', '?/createKey', /check this App.s keys before you try again/i, 'settings', (t) => unfold(t, 'keys')],
  ['app delete', '?/deleteApp', /couldn.t confirm that the App was deleted/i, 'settings', (t) => unfold(t, 'danger-zone')],
  ['worker retire', '?/retireWorker', /couldn.t confirm that the worker was retired/i, 'staff', async () => {}],
  ['worker release', '?/releaseWorker', /couldn.t confirm that the hold was released/i, 'staff', async () => {}],
];

describe('an App-page POST that fails at the network layer', () => {
  it.each(FORMS)('%s: shows its own unknown-outcome copy, not the transport text, and can submit again', async (_n, action, copy, tab, open) => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const target = await mountPage(tab);
    await open(target);
    // Choosing Unlink on a row fills the hidden form's Agent and submits it; the submit that follows is the one under test.
    if (action === '/removeAgent') {
      rowMenuItems(target, 'Unlink')[0]?.click();
      await tick(3);
    }
    const form = target.querySelector<HTMLFormElement>(`form[action$="${action}"]:not(:has(input[value^="installAgent"]))`);
    expect(form, `form ${action} is in the page`).not.toBeNull();
    // Superforms validates its own state, so the field a reader fills is filled the way a reader does.
    const select = form!.querySelector<HTMLSelectElement>('select[name="agentId"]');
    if (select) { select.value = 'ag2'; select.dispatchEvent(new Event('change', { bubbles: true })); }
    const label = form!.querySelector<HTMLInputElement>('input[name="label"]');
    if (label) { label.value = 'ci'; label.dispatchEvent(new Event('input', { bubbles: true })); }
    await tick(2);
    const thrown: unknown[] = [];
    await submitEnhancedWithResult(form!, networkFailure()).catch((e) => thrown.push(e));
    await tick(3);
    expect(thrown).toEqual([]);
    expect(target.textContent).toMatch(copy);
    expect(target.textContent).not.toContain('Failed to fetch');
    expect((await submitEnhanced(form!)).cancelled).toBe(false);
  });
});

describe('an answer that arrives after the App changed', () => {
  it.each([[false], [true]])('a link POST that fails (App changed first: %s) shows the copy only on the App it was sent from', async (moved) => {
    const target = await mountPage('settings');
    await unfold(target, 'agents');
    const form = target.querySelector<HTMLFormElement>('form[action$="/addAgent"]:not(:has(input[value^="installAgent"]))')!;
    const select = form.querySelector<HTMLSelectElement>('select[name="agentId"]')!;
    select.value = 'ag2';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await tick(2);
    const deliver = await beginEnhanced(form);
    const data = props!.data;
    if (moved) props!.data = { ...data, app: { ...(data.app as object), id: 'a2' } };
    await tick(3);
    await deliver(networkFailure()).catch(() => undefined);
    await tick(3);
    expect(/before you try again/i.test(target.textContent ?? '')).toBe(!moved);
  });
});
