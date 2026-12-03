/**
 * portal#2751 slice 16: every superForm on the node page that kept superforms' default `onError` now names the shared
 * one. A POST that gets no answer shows that form's own unknown-outcome copy (a create sends the person to check
 * first; a change may be repeated), never the transport text, and leaves the form able to submit again. An answered
 * refusal never shows that copy.
 */
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { flushSync } from 'svelte';
import { get } from 'svelte/store';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { page, resetStubPage, setStubPage } from '$lib/test/stubs/app-stores';
import { navigationCalls, navigationHooks, resetNavigationCalls } from '$lib/test/stubs/app-navigation';
import { submitEnhanced, submitEnhancedWithResult } from '$lib/test/stubs/app-forms';
import { MOVE_NODE_MUTATION, NODE_BY_ID_QUERY, NODE_DATA_READ_QUERY, NODE_QUERY, NODE_REVISIONS_PAGE_QUERY, UPDATE_NODE_MUTATION } from '$lib/server/queries';
import Page from './+page.svelte';
import { actions, load } from './+page.server';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));
vi.mock('$lib/server/guards', () => ({ requireNonConsumer: vi.fn().mockResolvedValue(undefined) }));

const NODE = {
  id: 'leaf-pk', memoryId: 'mem-A', loc: 'foo', name: 'Foo', revision: 4,
  nodeType: 'info', alias: null, description: null, content: 'body', abstract: 'sum',
  tokens: null, tags: [], seq: null, data: null, properties: null,
  objectType: null, ownerRepo: null, role: null,
  isRunnable: false, createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-10-01T00:00:00Z',
  outgoingEdges: [], incomingEdges: [],
  memory: { id: 'mem-A', urn: 'hrn:mem:acme.com:mem-a' },
};
const PARENT = {
  canWriteMemory: true,
  graph: { id: 'mem-A', urn: 'hrn:mem:acme.com:mem-a', name: 'Mem A', class: 'org', isEncrypted: false, schema: null },
  graphNodes: [{ id: 'leaf-pk', memoryId: 'mem-A', loc: 'foo', name: 'Foo', nodeType: 'info', tags: [] }],
  isConsumerMode: false,
  activeOrgId: 'org-1',
  user: { id: 'u1' },
};
const HREF = 'http://localhost/app/memories/mem-A/nodes/leaf-pk?tab=settings';
const OCCUPIED = Object.assign(new Error('occupied'), {
  response: { errors: [{ message: 'A node already occupies loc taken', extensions: { code: 'NODE_ALREADY_EXISTS' } }] },
});

const mounted: Array<Mounted<Record<string, unknown>>> = [];
/** Resolves when the most recent reload has put the fresh loader data in place. */
let reloaded: () => Promise<void> = async () => {};
/** Kit hands the page store's action data to the page as its `form` prop; the stub's applyAction sets only the store. */
let mirrorKitForm: () => void = () => {};
/** Restored in afterEach: a spy left installed would hide a real warning in every later test file's run order (portal#2005 F8). */
let warnSpy: MockInstance<typeof console.warn>;
beforeEach(() => {
  mockRequest.mockReset();
  mockRequest.mockImplementation(async (doc: string) => {
    if (doc === NODE_BY_ID_QUERY || doc === NODE_QUERY || doc === NODE_DATA_READ_QUERY) return { node: NODE };
    if (doc === NODE_REVISIONS_PAGE_QUERY) return { nodeRevisionsPage: { items: [], total: 0, hasMore: false } };
    if (doc === MOVE_NODE_MUTATION) throw OCCUPIED;
    return { memories: { items: [], total: 0 }, node: null, nodeRevisions: [] };
  });
  resetNavigationCalls();
  warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => {
  warnSpy.mockRestore();
  while (mounted.length) mounted.pop()!.unmount();
  delete navigationHooks.onInvalidateAll;
  vi.unstubAllGlobals();
  resetStubPage();
  document.body.innerHTML = '';
});

async function loaderData() {
  const data = (await load({
    params: { id: 'mem-A', nodeId: 'leaf-pk' },
    locals: { token: 'tok' },
    url: new URL(HREF),
    parent: vi.fn().mockResolvedValue(PARENT),
  } as never)) as Record<string, unknown>;
  return { ...PARENT, ...data };
}

async function mountSettings() {
  setStubPage(HREF, { id: 'mem-A', nodeId: 'leaf-pk' });
  const data = await loaderData();
  page.update((p) => ({ ...p, data }));
  const props = reactiveProps<Record<string, unknown>>({ data, form: null });
  const m = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  mirrorKitForm = () => {
    props.form = (get(page) as { form?: unknown }).form ?? null;
  };
  mounted.push(m);
  if (!m.target.isConnected) document.body.appendChild(m.target);
  await tick();
  flushSync();
  // The reload, as kit runs it: fresh loader data, and no action `form`.
  // One promise per mount, resolved by the first reload and never replaced: each test saves once, and since
  // portal#1882 awaits the reload inside onResult, the submit can settle after the reload has finished.
  let done!: () => void;
  const reload = new Promise<void>((r) => (done = r));
  reloaded = () => reload;
  navigationHooks.onInvalidateAll = async () => {
    const fresh = await loaderData();
    page.update((p) => ({ ...p, data: fresh, form: null }));
    props.data = fresh;
    props.form = null;
    done();
  };
  return m;
}


const networkFailure = () => ({ type: 'error', status: 500, error: new TypeError('Failed to fetch') }) as never;

async function mountPage() {
  setStubPage(HREF, { id: 'mem-A', nodeId: 'leaf-pk' });
  const data = await loaderData();
  page.update((p) => ({ ...p, data }));
  const props = reactiveProps<Record<string, unknown>>({ data, form: null });
  const m = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  if (!m.target.isConnected) document.body.appendChild(m.target);
  await tick();
  flushSync();
  return m.target;
}

function openMenuItem(target: HTMLElement, label: string) {
  target.querySelector<HTMLButtonElement>('button[aria-label^="Actions for"]')!.click();
  flushSync();
  [...target.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((b) => b.textContent?.trim() === label)!.click();
  flushSync();
}

const FORMS: ReadonlyArray<readonly [string, string, RegExp, string | null]> = [
  ['duplicate', 'form[action="?/duplicate"]', /check this memory.s nodes before you try again/i, null],
  ['convert to task', 'form[action="?/convertToTask"]', /couldn.t confirm that the node was converted to a task/i, null],
  ['delete', 'form[action="?/delete"]', /couldn.t confirm that the node was deleted/i, 'Delete'],
];

describe('a node-page POST that fails at the network layer', () => {
  it.each(FORMS)('%s: shows its own unknown-outcome copy, not the transport text, and can submit again', async (_n, selector, copy, menu) => {
    const target = await mountPage();
    if (menu) openMenuItem(target, menu);
    const form = target.querySelector<HTMLFormElement>(selector);
    expect(form, `${selector} is in the page`).not.toBeNull();
    const thrown: unknown[] = [];
    await submitEnhancedWithResult(form!, networkFailure()).catch((e) => thrown.push(e));
    await tick(3);
    flushSync();
    expect(thrown).toEqual([]);
    expect(target.textContent).toMatch(copy);
    expect(target.textContent).not.toContain('Failed to fetch');
    expect((await submitEnhanced(form!)).cancelled).toBe(false);
  });
});
