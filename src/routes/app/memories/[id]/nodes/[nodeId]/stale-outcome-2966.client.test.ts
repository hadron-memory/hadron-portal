/**
 * portal#2966: one node page serves every node the reader opens, so a request sent from node A can answer after
 * the reader moved to node B. Whatever it answers (a failure copy, a success redirect, a dead fetch's banner),
 * it must not be applied to B, and B's reader must still be told that A's request may have gone through, because
 * the server may have committed it.
 *
 * The route remounts the page per node, and superforms drops every hook of a destroyed form, so the page ends its
 * own in-flight requests when the reader leaves the node. Kit returns on an abort before it calls any handler
 * (`@sveltejs/kit` runtime/app/forms.js, `AbortError`), which `answerAsKit` models: a handler whose request was
 * aborted is never called. Each leg sends from A, moves to B through the route's real layout
 * (see NodeRoute.harness.svelte), and lets A's request answer late.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { page, setStubPage } from '$lib/test/stubs/app-stores';
import { beginEnhanced, kitAppliedResults, lastRequestSignal, resetKitAppliedResults } from '$lib/test/stubs/app-forms';
import { navigationCalls, navigationHooks, resetNavigationCalls } from '$lib/test/stubs/app-navigation';
import { NODE_BY_ID_QUERY, NODE_QUERY, NODE_REVISIONS_PAGE_QUERY, NODE_APPROVAL_QUERY } from '$lib/server/queries';
import { COMMENT_THREADS_QUERY, NODE_COMMENT_SUMMARY_QUERY, SELF_MEMORY_ACCESS_QUERY } from '$lib/server/comments';
import { createNodeStrings } from '$lib/i18n/create-node-strings';
import Harness from './NodeRoute.harness.svelte';
import { load } from './+page.server';

const mockRequest = vi.fn();
// A node with one saved revision, so the History tab offers its actions.
let withRevisions = false;
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));
vi.mock('$lib/server/guards', () => ({ requireNonConsumer: vi.fn().mockResolvedValue(undefined) }));

const NODE_ROUTE_ID = '/app/memories/[id]/nodes/[nodeId]';
const A = { id: 'leaf-pk', loc: 'foo', name: 'Foo' };
const B = { id: 'other-pk', loc: 'bar', name: 'Bar' };
const URN_A = 'hrn:node:acme.com:mem-a:foo';
const nodeOf = (n: typeof A) => ({
  id: n.id, memoryId: 'mem-A', loc: n.loc, name: n.name, revision: 4,
  nodeType: 'info', alias: null, description: null, content: 'body', abstract: null,
  tokens: null, tags: [], seq: null, data: null, properties: null, ownerRepo: null,
  isRunnable: true, createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-10-01T00:00:00Z',
  outgoingEdges: [], incomingEdges: [],
  memory: { id: 'mem-A', urn: 'hrn:mem:acme.com:mem-a', name: 'Mem A', appId: null },
});
const PARENT = {
  graph: { id: 'mem-A', urn: 'hrn:mem:acme.com:mem-a', name: 'Mem A', class: 'knowledge', isEncrypted: false },
  graphNodes: [A, B].map((n) => ({ id: n.id, memoryId: 'mem-A', loc: n.loc, name: n.name, nodeType: 'info', tags: [] })),
  isConsumerMode: false,
  activeOrgId: 'org-1',
  user: { id: 'u1' },
};

beforeEach(() => {
  withRevisions = false;
  mockRequest.mockReset();
  resetNavigationCalls();
  resetKitAppliedResults();
  setStubPage(`http://localhost/app/memories/mem-A/nodes/${A.id}`, { id: 'mem-A', nodeId: A.id });
  page.update((p) => ({ ...p, route: { id: NODE_ROUTE_ID }, data: { node: { id: A.id } } }));
  mockRequest.mockImplementation(async (doc: string, vars?: { ref?: string }) => {
    if (doc === NODE_BY_ID_QUERY || doc === NODE_QUERY) return { node: nodeOf(vars?.ref === B.id ? B : A) };
    if (doc === NODE_REVISIONS_PAGE_QUERY) {
      const items = withRevisions ? [{ id: 'r0', revNo: 0, nodeId: A.id, loc: 'foo', name: 'Foo', alias: null, description: null, tags: [], editedBy: null, revLabel: null, changedFields: [], createdAt: '2026-10-01T00:00:00Z' }] : [];
      return { nodeRevisionsPage: { items, total: items.length, hasMore: false } };
    }
    if (doc === COMMENT_THREADS_QUERY) return { commentThreads: { total: 0, items: [] } };
    if (doc === NODE_COMMENT_SUMMARY_QUERY) {
      return { node: { id: A.id, revision: 4, memory: { id: 'mem-A', urn: PARENT.graph.urn }, commentSummary: { openThreads: 0, resolvedThreads: 0, comments: 0, viewerOpenThreadId: null } } };
    }
    if (doc === SELF_MEMORY_ACCESS_QUERY) return { effectiveAccess: { canWrite: true, canManage: false } };
    if (doc === NODE_APPROVAL_QUERY) return { node: { id: A.id, revision: 4, approvalStatus: { state: 'SUPERSEDED', approval: { revision: 3, approvedAt: '2026-10-01T00:00:00Z', approvedBy: null, approvedByInfo: 'reviewer', hash: 'abc' } } } };
    return { memories: { items: [], total: 0 }, node: null, nodeRevisions: [] };
  });
});
const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  vi.unstubAllGlobals();
  while (mounted.length) mounted.pop()!.unmount();
  document.body.innerHTML = '';
});

async function settle() {
  for (let i = 0; i < 10; i++) await tick();
  flushSync();
}

async function dataFor(n: typeof A, search = '') {
  const loaded = (await load({
    params: { id: 'mem-A', nodeId: n.id },
    locals: { token: 'tok', user: { id: 'u1' }, impersonation: null },
    url: new URL(`http://localhost/app/memories/mem-A/nodes/${n.id}${search}`),
    parent: vi.fn().mockResolvedValue(PARENT),
  } as never)) as Record<string, unknown>;
  return {
    ...PARENT,
    ...loaded,
    testFlowApps: [{ id: 'app-1', name: 'App One', agents: null }],
    ancestorsKnown: true,
    breadcrumb: [{ label: 'Missing parent', path: 'missing', nodeId: null }, { label: n.name, path: `missing:${n.loc}`, nodeId: n.id }],
  };
}

async function mountNodeRoute(search = '') {
  const props = reactiveProps<Record<string, unknown>>({ data: await dataFor(A, search), form: null });
  const m = mountComponent(Harness as never, props as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  if (!m.target.isConnected) document.body.appendChild(m.target);
  await settle();
  return Object.assign(m.target, { props });
}
type Route = Awaited<ReturnType<typeof mountNodeRoute>>;

/** The router's move to another node: it updates the page store, clears page.form, then hands the page new data. */
async function navigateTo(target: Route, n: typeof A, search = '') {
  const url = new URL(`http://localhost/app/memories/mem-A/nodes/${n.id}${search}`);
  // Loaded first, then applied together: kit swaps the page store and the page's data in one step.
  const data = await dataFor(n, search);
  // The page's data changes first, as it does in the browser: the instance being left already holds the next node's
  // data when it is destroyed, so what it reports must have been read when its request was sent (QA F1).
  target.props.data = data;
  page.update((p) => ({ ...p, url, params: { id: 'mem-A', nodeId: n.id }, data: { node: { id: n.id } }, form: null }));
  await settle();
}

function openMenuItem(target: HTMLElement, label: string) {
  target.querySelector<HTMLButtonElement>('button[aria-label^="Actions for"]')!.click();
  flushSync();
  [...target.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((b) => b.textContent?.trim() === label)!.click();
  flushSync();
}
function typeMoveLoc(target: HTMLElement) {
  const input = target.querySelector<HTMLInputElement>('form[action="?/move"] input[type="text"]')!;
  input.value = 'elsewhere';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
}

const networkFailure = () => ({ type: 'error', status: 500, error: new TypeError('Failed to fetch') }) as never;
const redirect = (location: string) => ({ type: 'redirect', status: 303, location }) as never;
const notice = (t: HTMLElement) => t.querySelector<HTMLElement>('[data-testid="late-node-outcome"]');

// [name, form selector, A's own copy, how to reach the form, search]
const FORMS: ReadonlyArray<readonly [string, string, RegExp, (t: HTMLElement) => void, string]> = [
  ['duplicate', 'form[action="?/duplicate"]', /couldn.t confirm that the copy was created/i, () => {}, ''],
  ['convert to task', 'form[action="?/convertToTask"]', /couldn.t confirm that the node was converted/i, () => {}, ''],
  ['delete', 'form[action="?/delete"]', /couldn.t confirm that the node was deleted/i, (t) => openMenuItem(t, 'Delete'), ''],
  ['move', 'form[action="?/move"]', /couldn.t confirm that the node was moved/i, (t) => { openMenuItem(t, 'Move'); typeMoveLoc(t); }, ''],
  ['test run', 'form[action="?/testFlow"]', /couldn.t confirm that the test run was created/i, (t) => openMenuItem(t, 'Run'), ''],
  ['create parent', 'form[action="?/createParent"]', /couldn.t confirm that the parent node was created/i, () => {}, ''],
  ['flow save', 'form[action="?/updateFlow"]', /couldn.t confirm that the flow was saved/i, () => {}, '?tab=flow'],
  ['approve', 'form[action="?/approveNode"]', /couldn.t confirm that the approval was recorded/i, () => {}, ''],
  ['verify', 'form[action="?/verifyNode"]', /couldn.t confirm that the verification was recorded/i, () => {}, ''],
];

/** Kit calls the result handler only for a request that was not aborted. */
async function answerAsKit(signal: AbortSignal, deliver: (result: never) => Promise<void>, result: never) {
  if (!signal.aborted) await deliver(result);
}
const toldAboutA = (t: HTMLElement) => {
  const told = notice(t);
  expect(told, 'B tells its reader about A\'s request').not.toBeNull();
  expect(told!.textContent).toMatch(/still waiting when you left it/i);
  expect(told!.textContent).toMatch(/may or may not have gone through/i);
  expect(told!.textContent).toContain('Foo');
  // The Urn chip shows the URN split into its type and value; the whole of it is on the chip's title.
  expect(told!.innerHTML).toContain(`title="${URN_A}"`);
};

describe('case 1: a failure from node A that lands after the move to node B', () => {
  it.each(FORMS)('%s: B shows none of A\'s copy and no transport text, and is told A\'s request may have gone through', async (_n, selector, copy, open, search) => {
    const target = await mountNodeRoute(search);
    open(target);
    const formA = target.querySelector<HTMLFormElement>(selector)!;
    const deliver = await beginEnhanced(formA);
    const signal = lastRequestSignal(formA);
    await navigateTo(target, B, search);
    await answerAsKit(signal, deliver, networkFailure());
    await settle();
    expect(target.textContent).not.toMatch(copy);
    expect(target.textContent).not.toContain('Failed to fetch');
    toldAboutA(target);
  });

  it.each(FORMS)('%s: also when B submitted the same form while A was in flight; B\'s own failure still shows', async (_n, selector, copy, open, search) => {
    const target = await mountNodeRoute(search);
    open(target);
    const formA = target.querySelector<HTMLFormElement>(selector)!;
    const deliverA = await beginEnhanced(formA);
    const signalA = lastRequestSignal(formA);
    await navigateTo(target, B, search);
    open(target);
    const formB = target.querySelector<HTMLFormElement>(selector)!;
    const deliverB = await beginEnhanced(formB);
    const signalB = lastRequestSignal(formB);
    await answerAsKit(signalA, deliverA, networkFailure());
    await settle();
    expect(target.textContent, 'A\'s late failure leaves no copy on B').not.toMatch(copy);
    expect(signalB.aborted, 'B\'s own request is not touched').toBe(false);
    await answerAsKit(signalB, deliverB, networkFailure());
    await settle();
    expect(target.textContent, 'B\'s own failure shows its copy').toMatch(copy);
    expect(target.textContent).not.toContain('Failed to fetch');
    toldAboutA(target);
  });

  it('a request that was answered before the reader moved is not reported', async () => {
    const target = await mountNodeRoute();
    openMenuItem(target, 'Delete');
    const deliver = await beginEnhanced(target.querySelector<HTMLFormElement>('form[action="?/delete"]')!);
    await deliver(networkFailure());
    await settle();
    await navigateTo(target, B);
    expect(notice(target)).toBeNull();
  });
});

describe('case 2: a success redirect from node A that lands after the move to node B', () => {
  it.each([
    ['duplicate', 'form[action="?/duplicate"]', () => {}, '/app/memories/mem-A/nodes/copy-pk'],
    ['move', 'form[action="?/move"]', (t: HTMLElement) => { openMenuItem(t, 'Move'); typeMoveLoc(t); }, '/app/memories/mem-A/nodes/leaf-pk'],
    ['delete', 'form[action="?/delete"]', (t: HTMLElement) => openMenuItem(t, 'Delete'), '/app/memories/mem-A'],
    ['test run', 'form[action="?/testFlow"]', (t: HTMLElement) => openMenuItem(t, 'Run'), '/app/memories/mem-A/runs/run-1'],
  ])('%s: the redirect is not applied, the reader stays on B, and B is told', async (_n, selector, open, location) => {
    const target = await mountNodeRoute();
    open(target);
    const formA = target.querySelector<HTMLFormElement>(selector)!;
    const deliver = await beginEnhanced(formA);
    const signal = lastRequestSignal(formA);
    await navigateTo(target, B);
    resetKitAppliedResults();
    resetNavigationCalls();
    await answerAsKit(signal, deliver, redirect(location));
    await settle();
    expect(signal.aborted, 'A\'s request is ended when the reader leaves A').toBe(true);
    expect(kitAppliedResults.filter((r) => (r as { type?: string })?.type === 'redirect'), 'kit was not asked to follow the redirect').toEqual([]);
    expect(navigationCalls.filter((c) => c.fn === 'goto')).toEqual([]);
    toldAboutA(target);
  });

  it('a late answered failure is not applied to B either', async () => {
    const target = await mountNodeRoute();
    openMenuItem(target, 'Delete');
    const formA = target.querySelector<HTMLFormElement>('form[action="?/delete"]')!;
    const deliver = await beginEnhanced(formA);
    const signal = lastRequestSignal(formA);
    await navigateTo(target, B);
    resetKitAppliedResults();
    await answerAsKit(signal, deliver, { type: 'failure', status: 409, data: { form: { id: 'x', valid: false, posted: true, errors: {}, data: { _kind: 'deleteNode', hard: false }, message: { type: 'error', text: 'That node is locked.' } } } } as never);
    await settle();
    expect(kitAppliedResults).toEqual([]);
    expect(target.textContent).not.toContain('That node is locked.');
    toldAboutA(target);
  });

  it('a request that is still on its own node is applied as before: not ended, its redirect followed, no notice', async () => {
    const target = await mountNodeRoute();
    openMenuItem(target, 'Delete');
    const formA = target.querySelector<HTMLFormElement>('form[action="?/delete"]')!;
    const deliver = await beginEnhanced(formA);
    resetKitAppliedResults();
    await deliver(redirect('/app/memories/mem-A'));
    await settle();
    expect(lastRequestSignal(formA).aborted).toBe(false);
    expect(kitAppliedResults.filter((r) => (r as { type?: string })?.type === 'redirect')).toHaveLength(1);
    expect(notice(target)).toBeNull();
  });

  it('a request still pending when the reader leaves the node page altogether is ended too', async () => {
    const target = await mountNodeRoute();
    openMenuItem(target, 'Delete');
    const formA = target.querySelector<HTMLFormElement>('form[action="?/delete"]')!;
    await beginEnhanced(formA);
    const signal = lastRequestSignal(formA);
    mounted.pop()!.unmount();
    expect(signal.aborted).toBe(true);
  });
});

describe('case 3: a stalled request from node A does not hold up node B', () => {
  it.each(FORMS)('%s: while A\'s request is still pending, the same form on B submits at once', async (_n, selector, _copy, open, search) => {
    const target = await mountNodeRoute(search);
    open(target);
    const formA = target.querySelector<HTMLFormElement>(selector)!;
    // What the button is before anything is sent (some are disabled until their fields are filled).
    const baseline = formA.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled;
    await beginEnhanced(formA);
    await navigateTo(target, B, search);
    open(target);
    const formB = target.querySelector<HTMLFormElement>(selector)!;
    const submit = formB.querySelector<HTMLButtonElement>('button[type="submit"]');
    // No wait, no timeout: A has not answered, and B's form is not held by it.
    expect(submit?.disabled, 'B\'s button is as it was before A sent anything').toBe(baseline);
    const sent = await beginEnhanced(formB);
    expect(typeof sent).toBe('function');
    expect(lastRequestSignal(formB).aborted).toBe(false);
  });
});

describe('the page\'s own fetch saves (the Source editor)', () => {
  const buttonNamed = (t: HTMLElement, label: string) => Array.from(t.querySelectorAll('button')).find((b) => b.textContent?.trim() === label);

  it('a content save in flight when the reader moves is ended and reported, and never reloads B', async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    let release!: () => void;
    let signal: AbortSignal | undefined;
    const fetchMock = vi.fn((_url: unknown, init?: { signal?: AbortSignal }) => {
      signal = init?.signal;
      return new Promise((resolve, reject) => {
        release = () => resolve({ text: async () => JSON.stringify({ type: 'success', status: 200, data: '[]' }) });
        // What the browser does with an aborted request.
        signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const target = await mountNodeRoute();
    buttonNamed(target, 'Source')!.click();
    flushSync();
    const area = Array.from(target.querySelectorAll<HTMLTextAreaElement>('textarea')).find((a) => a.placeholder === createNodeStrings.contentSourcePlaceholder())!;
    area.value = 'edited draft';
    area.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    const save = Array.from(buttonNamed(target, 'Preview')!.parentElement!.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Save')!;
    save.click();
    await settle();
    expect(String(fetchMock.mock.calls.at(-1)![0])).toContain('?/updateContent');
    await navigateTo(target, B);
    resetNavigationCalls();
    release();
    await settle();
    expect(signal?.aborted, 'A\'s save is ended when the reader leaves A').toBe(true);
    expect(navigationCalls.filter((c) => c.fn === 'invalidateAll'), 'B is not reloaded by A\'s save').toEqual([]);
    toldAboutA(target);
  });

  it('a revision action whose body is still arriving when the reader moves is ended and reported, and never reloads B', async () => {
    withRevisions = true;
    let signal: AbortSignal | undefined;
    let release!: () => void;
    const fetchMock = vi.fn((_url: unknown, init?: { signal?: AbortSignal }) => {
      signal = init?.signal;
      // The headers arrive at once; the body does not, and an abort ends it, as in the browser.
      return Promise.resolve({
        ok: true,
        json: () => new Promise((resolve, reject) => {
          release = () => resolve({});
          signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
        }),
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const target = await mountNodeRoute('?tab=history');
    buttonNamed(target, 'Clear')!.click();
    flushSync();
    buttonNamed(target, 'Clear all')!.click();
    await settle();
    expect(String(fetchMock.mock.calls.at(-1)![0])).toContain('/revisions');
    await navigateTo(target, B, '?tab=history');
    resetNavigationCalls();
    release();
    await settle();
    expect(signal?.aborted, 'A\'s revision action is ended when the reader leaves A').toBe(true);
    expect(navigationCalls.filter((c) => c.fn === 'invalidateAll'), 'B is not reloaded by A\'s action').toEqual([]);
    toldAboutA(target);
  });

  it('a second label save started while the first one\'s refresh is pending stays tracked when the first ends', async () => {
    withRevisions = true;
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    const signals: (AbortSignal | undefined)[] = [];
    const fetchMock = vi.fn((_url: unknown, init?: { signal?: AbortSignal }) => {
      signals.push(init?.signal);
      // The first label write is answered at once; the second never is, and an abort ends it, as in the browser.
      if (signals.length === 1) return Promise.resolve({ ok: true, json: async () => ({}) });
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const target = await mountNodeRoute('?tab=history');
    let finishFirstRefresh!: () => void;
    navigationHooks.onInvalidateAll = () => new Promise<void>((resolve) => { finishFirstRefresh = resolve; });
    const saveLabelOnRow = async () => {
      target.querySelector<HTMLButtonElement>('button[data-revision-id]')!.click();
      flushSync();
      Array.from(document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')).find((b) => b.textContent?.trim() === 'Edit label')!.click();
      flushSync();
      await settle();
      document.querySelector<HTMLButtonElement>('[data-testid="revision-label-save"]')!.click();
      await settle();
    };
    await saveLabelOnRow(); // written; its list refresh is still pending
    await saveLabelOnRow(); // a second write, sent meanwhile
    expect(fetchMock).toHaveBeenCalledTimes(2);
    finishFirstRefresh(); // the first action ends here
    await settle();
    await navigateTo(target, B, '?tab=history');
    await settle();
    expect(signals[1]?.aborted, 'the second label write is still tracked, so it is ended').toBe(true);
    toldAboutA(target);
  });
});
