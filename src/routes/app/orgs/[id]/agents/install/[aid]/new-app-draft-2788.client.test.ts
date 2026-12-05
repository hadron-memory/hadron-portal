/**
 * portal#2788: a page-data refresh (the one a completing existing-App install asks for, #2780) must not
 * overwrite the New app draft. A real change of Agent or install target still reseeds it.
 *
 * The data comes from the REAL loader: whether Superforms rebinds depends on the shape it returns.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { page, resetStubPage } from '$lib/test/stubs/app-stores';
import { submitEnhancedWithResult, resetKitAppliedResults } from '$lib/test/stubs/app-forms';
import { ORGANIZATIONS_QUERY, ORG_APPS_FOR_REGISTER_QUERY } from '$lib/server/queries';
import { load } from './+page.server';
import Page from './+page.svelte';

const request = vi.hoisted(() => vi.fn());
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));
vi.mock('$lib/server/guards', () => ({ requireNonConsumer: vi.fn().mockResolvedValue(undefined) }));

const org = (id: string) => ({
  id, urn: `${id}.com`, name: id, members: [], apps: [],
  agents: [
    { id: 'helper', urn: `${id}.com:helper`, name: 'Helper', memoryItems: [] },
    { id: 'scribe', urn: `${id}.com:scribe`, name: 'Scribe', memoryItems: [] },
  ],
});

beforeEach(() => {
  request.mockImplementation(async (query: string) => {
    if (query === ORGANIZATIONS_QUERY) return { organizations: { items: [org('acme'), org('globex')], total: 2 } };
    if (query === ORG_APPS_FOR_REGISTER_QUERY) return { apps: { items: [], total: 0 } };
    throw new Error(`unexpected query: ${query.slice(0, 60)}`);
  });
});

let props: { data: Record<string, unknown>; form: unknown };
let mounted: Mounted<Record<string, unknown>> | null = null;
afterEach(() => { mounted?.unmount(); mounted = null; resetKitAppliedResults(); resetStubPage(); });

const loadData = async (orgId = 'acme', aid = 'helper') =>
  (await load({ params: { id: orgId, aid }, locals: { token: 't' }, parent: async () => ({}) } as never)) as Record<string, unknown>;

/** What Kit does when fresh page data lands: the page store and the component's prop, action data null. */
async function deliver(data: Record<string, unknown>) {
  page.update((p) => ({ ...p, data, form: null }));
  props.data = data;
  await tick(3);
}

const seedOf = (data: Record<string, unknown>) => (data.formSeeds as { installForm: Record<string, unknown> }).installForm;
const refusal = (data: Record<string, unknown>) => ({
  ...seedOf(data), valid: false, errors: { urn: ['That URN is taken.'] }, message: { type: 'error', text: 'Not created.' },
});

/** `posted` builds the action data of a page rendered in answer to a native (no-JavaScript-yet) post. */
async function open(posted?: (data: Record<string, unknown>) => unknown) {
  const data = await loadData();
  page.update((p) => ({ ...p, data }));
  props = reactiveProps({ data, form: posted ? posted(data) : null });
  mounted = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  await tick(3);
  return mounted.target;
}

const field = (root: HTMLElement, id: string) => root.querySelector<HTMLInputElement>(`#${id}`)!;
async function type(root: HTMLElement, id: string, value: string) {
  const el = field(root, id);
  el.value = value;
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  await tick(3);
}
const draft = (root: HTMLElement) => ['name', 'urn', 'appType'].map((id) => field(root, id).value);

describe('#2788 the New app draft and page-data refreshes', () => {
  it('keeps every typed field when fresh data for the same Agent and org lands', async () => {
    const root = await open();
    await type(root, 'name', 'Unsaved draft');
    await type(root, 'urn', 'unsaved-urn');
    await type(root, 'appType', 'CHATBOT');
    await deliver(await loadData());
    expect(draft(root)).toEqual(['Unsaved draft', 'unsaved-urn', 'CHATBOT']);
  });

  it.each([
    ['Agent', 'acme', 'scribe', ['Scribe', 'scribe', 'WORKSTATION']],
    ['install target', 'globex', 'helper', ['Helper', 'helper', 'WORKSTATION']],
  ])('reseeds the defaults on a change of %s', async (_what, orgId, aid, expected) => {
    const root = await open();
    await type(root, 'name', 'Unsaved draft');
    await type(root, 'urn', 'unsaved-urn');
    await type(root, 'appType', 'CHATBOT');
    await deliver(await loadData(orgId, aid));
    expect(draft(root)).toEqual(expected);
  });

  it.each(['an enhanced submit', 'the page load'])('clears the old Agent’s refusal from %s on a change of Agent', async (source) => {
    const fromLoad = source === 'the page load';
    const root = await open(fromLoad ? (data) => ({ form: refusal(data) }) : undefined);
    if (!fromLoad) {
      const form = root.querySelector<HTMLFormElement>('form[action="?/install"]')!;
      await submitEnhancedWithResult(form, { type: 'failure', status: 409, data: { form: refusal(props.data) } });
      await tick(3);
    }
    expect(root.textContent).toContain('That URN is taken.');
    expect(root.textContent).toContain('Not created.');
    await deliver(await loadData('acme', 'scribe'));
    expect(root.textContent).not.toContain('That URN is taken.');
    expect(root.textContent).not.toContain('Not created.');
    expect(draft(root)).toEqual(['Scribe', 'scribe', 'WORKSTATION']);
  });
});
