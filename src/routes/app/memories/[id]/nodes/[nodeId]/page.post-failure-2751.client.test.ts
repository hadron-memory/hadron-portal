/**
 * portal#2751 slice 16: every superForm on the node page that kept superforms' default `onError` now names the shared
 * one. A POST that gets no answer shows that form's own unknown-outcome copy (a create sends the person to check
 * first; a change may be repeated), never the transport text, and leaves the form able to submit again. An answered
 * refusal shows its own text and never the unknown-outcome copy, even straight after a POST that got no answer.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { setStubPage } from '$lib/test/stubs/app-stores';
import { beginEnhanced, submitEnhanced, submitEnhancedWithResult } from '$lib/test/stubs/app-forms';
import { MOVE_NODE_MUTATION, NODE_BY_ID_QUERY, NODE_QUERY, NODE_REVISIONS_PAGE_QUERY, NODE_APPROVAL_QUERY } from '$lib/server/queries';
import { COMMENT_THREADS_QUERY, NODE_COMMENT_SUMMARY_QUERY, SELF_MEMORY_ACCESS_QUERY } from '$lib/server/comments';
// Static imports: the page is large (see form-ids.client.test.ts).
import Page from './+page.svelte';
import { actions, load } from './+page.server';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));
vi.mock('$lib/server/guards', () => ({ requireNonConsumer: vi.fn().mockResolvedValue(undefined) }));

const NODE = {
  id: 'leaf-pk', memoryId: 'mem-A', loc: 'foo', name: 'Foo', revision: 4,
  nodeType: 'info', alias: null, description: null, content: 'body', abstract: null,
  tokens: null, tags: [], seq: null, data: null, properties: null, ownerRepo: null,
  isRunnable: true, createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-10-01T00:00:00Z',
  outgoingEdges: [], incomingEdges: [],
  memory: { id: 'mem-A', urn: 'hrn:mem:acme.com:mem-a', name: 'Mem A', appId: null },
};
// A `knowledge` memory takes comments (hrn:node:hadronmemory.com:specs:cor:dmo:110:02).
const PARENT = {
  graph: { id: 'mem-A', urn: 'hrn:mem:acme.com:mem-a', name: 'Mem A', class: 'knowledge', isEncrypted: false },
  graphNodes: [{ id: 'leaf-pk', memoryId: 'mem-A', loc: 'foo', name: 'Foo', nodeType: 'info', tags: [] }],
  isConsumerMode: false,
  activeOrgId: 'org-1',
  user: { id: 'u1' },
};

beforeEach(() => {
  mockRequest.mockReset();
  setStubPage('http://localhost/app/memories/mem-A/nodes/leaf-pk', { id: 'mem-A', nodeId: 'leaf-pk' });
  mockRequest.mockImplementation(async (doc: string) => {
    if (doc === NODE_BY_ID_QUERY || doc === NODE_QUERY) return { node: NODE };
    if (doc === NODE_REVISIONS_PAGE_QUERY) return { nodeRevisionsPage: { items: [], total: 0, hasMore: false } };
    if (doc === COMMENT_THREADS_QUERY) return { commentThreads: { total: 0, items: [] } };
    if (doc === NODE_COMMENT_SUMMARY_QUERY) {
      return { node: { id: 'leaf-pk', revision: 4, memory: { id: 'mem-A', urn: PARENT.graph.urn }, commentSummary: { openThreads: 0, resolvedThreads: 0, comments: 0, viewerOpenThreadId: null } } };
    }
    if (doc === MOVE_NODE_MUTATION) {
      throw Object.assign(new Error('occupied'), { response: { errors: [{ message: 'A node already occupies loc taken', extensions: { code: 'NODE_ALREADY_EXISTS' } }] } });
    }
    if (doc === SELF_MEMORY_ACCESS_QUERY) return { effectiveAccess: { canWrite: true, canManage: false } };
    // Superseded approval: the approve form and the verify form are both offered.
    if (doc === NODE_APPROVAL_QUERY) return { node: { id: NODE.id, revision: NODE.revision, approvalStatus: { state: 'SUPERSEDED', approval: { revision: 3, approvedAt: '2026-10-01T00:00:00Z', approvedBy: null, approvedByInfo: 'reviewer', hash: 'abc' } } } };
    return { memories: { items: [], total: 0 }, node: null, nodeRevisions: [] };
  });
});
const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  document.body.innerHTML = '';
});

async function settle() {
  for (let i = 0; i < 10; i++) await tick();
  flushSync();
}

async function mountNodePage(search = '') {
  const loaded = (await load({
    params: { id: 'mem-A', nodeId: 'leaf-pk' },
    locals: { token: 'tok', user: { id: 'u1' }, impersonation: null },
    url: new URL(`http://localhost/app/memories/mem-A/nodes/leaf-pk${search}`),
    parent: vi.fn().mockResolvedValue(PARENT),
  } as never)) as Record<string, unknown>;
  const data = {
    ...PARENT,
    ...loaded,
    // What the loader derives from live apps and an unresolved ancestor path, supplied directly.
    testFlowApps: [{ id: 'app-1', name: 'App One', agents: null }],
    ancestorsKnown: true,
    breadcrumb: [{ label: 'Missing parent', path: 'missing', nodeId: null }, { label: 'Foo', path: 'missing:foo', nodeId: 'leaf-pk' }],
  };
  const props = reactiveProps<Record<string, unknown>>({ data, form: null });
  const m = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  if (!m.target.isConnected) document.body.appendChild(m.target);
  await settle();
  // Kit hands the action's answer to the page as its `form` prop; the stub applies it to the store only.
  return Object.assign(m.target, { props, loaded: data as Record<string, unknown>, answer: (data: Record<string, unknown>) => { props.form = data; } });
}

function openMenuItem(target: HTMLElement, label: string) {
  target.querySelector<HTMLButtonElement>('button[aria-label^="Actions for"]')!.click();
  flushSync();
  [...target.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((b) => b.textContent?.trim() === label)!.click();
  flushSync();
}

/** Move is offered only for a different location, so type one the way a reader does. */
function typeMoveLoc(target: HTMLElement) {
  const input = target.querySelector<HTMLInputElement>('form[action="?/move"] input[type="text"]')!;
  input.value = 'elsewhere';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
}

const networkFailure = () => ({ type: 'error', status: 500, error: new TypeError('Failed to fetch') }) as never;

// [name, form selector, the copy that names THIS action, how to reach the form]
const FORMS: ReadonlyArray<readonly [string, string, RegExp, (t: HTMLElement) => void]> = [
  ['duplicate', 'form[action="?/duplicate"]', /couldn.t confirm that the copy was created\. Check this memory.s nodes before/i, () => {}],
  ['convert to task', 'form[action="?/convertToTask"]', /couldn.t confirm that the node was converted to a task/i, () => {}],
  ['delete', 'form[action="?/delete"]', /couldn.t confirm that the node was deleted/i, (t) => openMenuItem(t, 'Delete')],
  ['move', 'form[action="?/move"]', /couldn.t confirm that the node was moved/i, (t) => { openMenuItem(t, 'Move'); typeMoveLoc(t); }],
  ['test run', 'form[action="?/testFlow"]', /couldn.t confirm that the test run was created\. Check this node.s runs before/i, (t) => openMenuItem(t, 'Run')],
  ['create parent', 'form[action="?/createParent"]', /couldn.t confirm that the parent node was created\. Check this memory.s nodes before/i, () => {}],
  ['flow save', 'form[action="?/updateFlow"]', /couldn.t confirm that the flow was saved/i, () => {}],
  ['approve', 'form[action="?/approveNode"]', /couldn.t confirm that the approval was recorded/i, () => {}],
  ['verify', 'form[action="?/verifyNode"]', /couldn.t confirm that the verification was recorded/i, () => {}],
];

describe('a node-page POST that fails at the network layer', () => {
  it.each(FORMS)('%s: shows its own unknown-outcome copy, not the transport text, and can submit again', async (_n, selector, copy, open) => {
    const target = await mountNodePage(selector.includes('updateFlow') ? '?tab=flow' : '');
    open(target);
    const form = target.querySelector<HTMLFormElement>(selector);
    expect(form, `${selector} is in the page`).not.toBeNull();
    const submit = form!.querySelector<HTMLButtonElement>('button[type="submit"]');
    const disabledBefore = submit?.disabled;
    const thrown: unknown[] = [];
    await submitEnhancedWithResult(form!, networkFailure()).catch((e) => thrown.push(e));
    await settle();
    expect(thrown).toEqual([]);
    expect(target.textContent).toMatch(copy);
    expect(target.textContent).not.toContain('Failed to fetch');
    // A second submit reaches the form again (it was not left "submitting"), and the visible control is not disabled.
    // (a control that is disabled because its fields are not filled stays as it was; it must not be stuck on "submitting")
    expect(submit?.disabled).toBe(disabledBefore);
    expect((await submitEnhanced(form!)).cancelled).toBe(false);
  });
});

describe('an answered refusal is not the unknown-outcome copy', () => {
  const refusal = (kind: string, text: string, id: string) => ({
    type: 'failure' as const,
    status: 409,
    data: { form: { id, valid: false, posted: true, errors: {}, data: { _kind: kind, ...(kind === 'moveNode' ? { target: 'hrn:node:acme.com:mem-a:elsewhere' } : { hard: false }) }, message: { type: 'error', text } } },
  });
  it.each([
    ['delete', 'form[action="?/delete"]', 'deleteNode', 'Delete'],
    ['move', 'form[action="?/move"]', 'moveNode', 'Move'],
  ] as const)('%s: a refusal after a POST that got no answer shows the refusal, not the stale copy', async (_n, selector, kind, menu) => {
    const target = await mountNodePage();
    openMenuItem(target, menu);
    if (menu === 'Move') typeMoveLoc(target);
    const form = target.querySelector<HTMLFormElement>(selector)!;
    await submitEnhancedWithResult(form, networkFailure());
    await settle();
    expect(target.textContent).toMatch(/couldn.t confirm/i);
    const answer = refusal(kind, 'That node is locked.', (target.loaded[kind === 'moveNode' ? 'moveForm' : 'deleteForm'] as { id: string }).id);
    await submitEnhancedWithResult(form, answer);
    target.answer(answer.data);
    await settle();
    expect(target.textContent).toContain('That node is locked.');
    expect(target.textContent).not.toMatch(/couldn.t confirm/i);
  });

  it('a refusal on its own never shows the unknown-outcome copy', async () => {
    const target = await mountNodePage();
    openMenuItem(target, 'Delete');
    const answer = refusal('deleteNode', 'That node is locked.', (target.loaded.deleteForm as { id: string }).id);
    await submitEnhancedWithResult(target.querySelector<HTMLFormElement>('form[action="?/delete"]')!, answer);
    target.answer(answer.data);
    await settle();
    expect(target.textContent).toContain('That node is locked.');
    expect(target.textContent).not.toMatch(/couldn.t confirm/i);
  });
});

describe('an answer that arrives after the reader moved to another node', () => {
  it.each([
    ['duplicate', 'form[action="?/duplicate"]', /couldn.t confirm that the copy was created/i, () => {}],
    ['convert to task', 'form[action="?/convertToTask"]', /couldn.t confirm that the node was converted/i, () => {}],
    ['delete', 'form[action="?/delete"]', /couldn.t confirm that the node was deleted/i, (t: HTMLElement) => openMenuItem(t, 'Delete')],
  ])('%s: a late failure shows nothing on the next node, and its own failure still shows there', async (_n, selector, copy, open) => {
    const target = await mountNodePage();
    open(target);
    const form = target.querySelector<HTMLFormElement>(selector)!;
    const deliver = await beginEnhanced(form);
    const data = target.props.data as Record<string, unknown>;
    target.props.data = { ...data, node: { ...(data.node as object), id: 'other-pk' } };
    await settle();
    await deliver(networkFailure());
    await settle();
    expect(target.textContent).not.toMatch(copy);
    // The next node's own POST is still reported.
    open(target);
    const again = target.querySelector<HTMLFormElement>(selector)!;
    await submitEnhancedWithResult(again, networkFailure());
    await settle();
    expect(target.textContent).toMatch(copy);
  });
});

describe('the real move action answers a refusal', () => {
  it('on a fresh page, its own occupied-location refusal shows and the unknown-outcome copy never does', async () => {
    const target = await mountNodePage();
    openMenuItem(target, 'Move');
    typeMoveLoc(target);
    const form = target.querySelector<HTMLFormElement>('form[action="?/move"]')!;
    const fd = new FormData();
    fd.set('_kind', 'moveNode');
    fd.set('target', 'hrn:node:acme.com:mem-a:taken');
    const r = (await (actions as Record<string, (e: never) => Promise<unknown>>).move({
      request: { formData: async () => fd },
      params: { id: 'mem-A', nodeId: 'leaf-pk' },
      locals: { token: 'tok' },
    } as never)) as { status: number; data: { form: { errors?: { target?: string[] }; message?: { text?: string } } } };
    expect(mockRequest.mock.calls.some(([q]) => q === MOVE_NODE_MUTATION), 'the move mutation was reached').toBe(true);
    const refusalText = r.data.form.errors?.target?.[0] ?? r.data.form.message?.text;
    expect(refusalText).toMatch(/already occupies/i);
    await submitEnhancedWithResult(form, { type: 'failure', status: r.status, data: r.data as never });
    target.answer(r.data as never);
    await settle();
    expect(target.textContent).toContain(refusalText);
    expect(target.textContent).not.toMatch(/couldn.t confirm/i);
  });

  it('its own refusal shows after a POST that got no answer, and the unknown-outcome copy is gone', async () => {
    const target = await mountNodePage();
    openMenuItem(target, 'Move');
    typeMoveLoc(target);
    const form = target.querySelector<HTMLFormElement>('form[action="?/move"]')!;
    await submitEnhancedWithResult(form, networkFailure());
    await settle();
    expect(target.textContent).toMatch(/couldn.t confirm that the node was moved/i);
    const fd = new FormData();
    fd.set('_kind', 'moveNode');
    fd.set('target', 'hrn:node:acme.com:mem-a:taken');
    const r = (await (actions as Record<string, (e: never) => Promise<unknown>>).move({
      request: { formData: async () => fd },
      params: { id: 'mem-A', nodeId: 'leaf-pk' },
      locals: { token: 'tok' },
    } as never)) as { status: number; data: { form: { errors?: { target?: string[] }; message?: { text?: string } } } };
    const refusalText = r.data.form.errors?.target?.[0] ?? r.data.form.message?.text;
    expect(mockRequest.mock.calls.some(([q]) => q === MOVE_NODE_MUTATION), 'the move mutation was reached').toBe(true);
    expect(refusalText, 'the action refused with the occupied-location text').toMatch(/already occupies/i);
    await submitEnhancedWithResult(form, { type: 'failure', status: r.status, data: r.data as never });
    target.answer(r.data as never);
    await settle();
    expect(target.textContent).toContain(refusalText);
    expect(target.textContent).not.toMatch(/couldn.t confirm/i);
  });
});

describe('the transport error kit also applies to the page', () => {
  it.each([
    ['duplicate', 'form[action="?/duplicate"]', () => {}],
    ['convert to task', 'form[action="?/convertToTask"]', () => {}],
    ['delete', 'form[action="?/delete"]', (t: HTMLElement) => openMenuItem(t, 'Delete')],
    ['move', 'form[action="?/move"]', (t: HTMLElement) => { openMenuItem(t, 'Move'); typeMoveLoc(t); }],
  ])('%s: is not shown raw beside the form\'s own copy', async (_n, selector, open) => {
    const target = await mountNodePage();
    open(target);
    const error = new TypeError('Failed to fetch');
    await submitEnhancedWithResult(target.querySelector<HTMLFormElement>(selector)!, { type: 'error', status: 500, error } as never);
    // What kit does with the same result: the error lands on the page's `form`.
    target.answer({ error } as never);
    await settle();
    expect(target.textContent).toMatch(/couldn.t confirm/i);
    expect(target.textContent).not.toContain('Failed to fetch');
  });

  it('another action\'s own page error is still shown', async () => {
    const target = await mountNodePage();
    target.answer({ error: 'Some other action failed' } as never);
    await settle();
    expect(target.textContent).toContain('Some other action failed');
  });
});
