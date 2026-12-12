/**
 * portal#3144: a refused Approve (409 or 403) stays on screen through the page reload that follows it.
 *
 * The reload delivers a fresh `data.approveForm` through the PAGE STORE, which superForm rebinds from and so clears its
 * message. A test that stubs `invalidateAll` and updates only the `data` prop passes on the broken page and proves
 * nothing (hrn:node:hadronmemory.com:hadron-portal:findings:invalidateall-drops-failed-action-form), so `reload()` here
 * pushes both: the page store (`form: null`, fresh data) and the `data` prop.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { page, setStubPage } from '$lib/test/stubs/app-stores';
import { submitEnhancedWithResult, submitEnhancedWithRawResult, beginEnhanced } from '$lib/test/stubs/app-forms';
import { NODE_BY_ID_QUERY, NODE_QUERY, NODE_REVISIONS_PAGE_QUERY, NODE_APPROVAL_QUERY, QUESTION_BY_REF_QUERY } from '$lib/server/queries';
import { COMMENT_THREADS_QUERY, NODE_COMMENT_SUMMARY_QUERY, SELF_MEMORY_ACCESS_QUERY } from '$lib/server/comments';
import Page from './+page.svelte';
import { load } from './+page.server';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));
vi.mock('$lib/server/guards', () => ({ requireNonConsumer: vi.fn().mockResolvedValue(undefined) }));

const REFUSAL = 'This node changed since you opened it. Review it, then approve again.';
const DENIED = 'Only a decider can approve.';
let revision = 4;
let approvalState: 'NOT_APPROVED' | 'APPROVED' | 'NOT_APPLICABLE' = 'NOT_APPROVED';
let asQuestion = false;
let questionState = 'ANSWERED_UNCONFIRMED';
let canWrite = true;
/** Every POST the page's forms sent, as kit's enhance would: the stub form driver sends none itself, so `post()` stands in for it. */
let posts: string[] = [];
const post = async (form: HTMLFormElement) => { await fetch(form.action, { method: 'POST', body: new FormData(form) }); };

const node = () => ({
  role: asQuestion ? 'question' : 'info',
  id: 'leaf-pk', memoryId: 'mem-A', loc: 'foo', name: 'Foo', revision,
  nodeType: 'info', alias: null, description: null, content: 'body', abstract: null,
  tokens: null, tags: [], seq: null, data: null, properties: null, ownerRepo: null,
  isRunnable: false, createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-10-01T00:00:00Z',
  outgoingEdges: [], incomingEdges: [],
  memory: { id: 'mem-A', urn: 'hrn:mem:acme.com:mem-a', name: 'Mem A', appId: null },
});
const PARENT = {
  graph: { id: 'mem-A', urn: 'hrn:mem:acme.com:mem-a', name: 'Mem A', class: 'knowledge', isEncrypted: false },
  graphNodes: [{ id: 'leaf-pk', memoryId: 'mem-A', loc: 'foo', name: 'Foo', nodeType: 'info', tags: [] }],
  isConsumerMode: false, activeOrgId: 'org-1', user: { id: 'u1' },
};
// The memory layout supplies canWriteMemory; a read-only reader has it false.
const layoutAccess = () => ({ canWriteMemory: canWrite });
const QUESTION = () => ({
  id: 'q-1', urn: 'hrn:node:acme.com:m:q', portalUrl: null, code: 'Q1', title: 'Which?', background: null, whyNow: null, priority: 'NORMAL',
  tier: 'APPROVED', authorizes: false, state: questionState, answered: true, revSeq: revision, viewerIsDecider: true, viewerMayAnswer: true,
  neededBy: null, defaultAction: null, askedAt: '2026-11-18T10:00:00Z', answeredAt: '2026-11-18T11:00:00Z', options: [],
  recommendation: null, noRecommendationReason: null, answer: null, answers: [], blocks: [], sources: [], specsTouched: [], specsMustChange: [],
  deciders: [], assignee: null, effectiveAssignee: null, askedBy: null, withdrawn: null,
});

beforeEach(() => {
  revision = 4; approvalState = 'NOT_APPROVED'; asQuestion = false; questionState = 'ANSWERED_UNCONFIRMED'; canWrite = true; posts = [];
  vi.stubGlobal('fetch', vi.fn(async (url: unknown, init?: { method?: string }) => { if (init?.method === 'POST') posts.push(String(url)); return new Response('{}'); }));
  mockRequest.mockReset();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  setStubPage('http://localhost/app/memories/mem-A/nodes/leaf-pk', { id: 'mem-A', nodeId: 'leaf-pk' });
  mockRequest.mockImplementation(async (doc: string) => {
    if (doc === NODE_BY_ID_QUERY || doc === NODE_QUERY) return { node: node() };
    if (doc === NODE_REVISIONS_PAGE_QUERY) return { nodeRevisionsPage: { items: [], total: 0, hasMore: false } };
    if (doc === COMMENT_THREADS_QUERY) return { commentThreads: { total: 0, items: [] } };
    if (doc === NODE_COMMENT_SUMMARY_QUERY) return { node: { id: 'leaf-pk', revision, memory: { id: 'mem-A', urn: PARENT.graph.urn }, commentSummary: { openThreads: 0, resolvedThreads: 0, comments: 0, viewerOpenThreadId: null } } };
    if (doc === SELF_MEMORY_ACCESS_QUERY) return { effectiveAccess: { canWrite, canManage: false } };
    if (doc === QUESTION_BY_REF_QUERY) return { question: QUESTION() };
    if (doc === NODE_APPROVAL_QUERY) return { node: { id: 'leaf-pk', revision, approvalStatus: { state: approvalState, approval: null } } };
    return { memories: { items: [], total: 0 }, node: null, nodeRevisions: [] };
  });
});
const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); vi.unstubAllGlobals(); });

async function settle() { for (let i = 0; i < 10; i++) await tick(); flushSync(); }
const loadData = async () => ({
  ...PARENT,
  ...layoutAccess(),
  ...((await load({
    params: { id: 'mem-A', nodeId: 'leaf-pk' },
    locals: { token: 'tok', user: { id: 'u1' }, impersonation: null },
    url: new URL('http://localhost/app/memories/mem-A/nodes/leaf-pk'),
    parent: vi.fn().mockResolvedValue(PARENT),
  } as never)) as Record<string, unknown>),
});
let props: Record<string, unknown>;
async function mountPage() {
  props = reactiveProps<Record<string, unknown>>({ data: await loadData(), form: null });
  const m = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await settle();
  return m;
}
/** What `invalidateAll()` does: a fresh load reaches the component through BOTH the page store and the `data` prop, with no `form`. */
async function reload() {
  const data = await loadData();
  page.update((p) => ({ ...p, form: null, data }));
  props.data = data; props.form = null;
  await settle();
}
const refusal = (status: number, text: string) => ({
  type: 'failure' as const, status,
  data: { form: { id: 'approveNode', valid: true, posted: true, errors: {}, data: { _kind: 'approveNode', revision: 4 }, message: { type: 'error', text } } },
});
/** Press Approve and deliver `result`: kit hands the answer to the page as its `form` prop as well. */
async function press(form: HTMLFormElement, result: ReturnType<typeof refusal>) {
  await submitEnhancedWithResult(form, result, { update: async () => {}, beforeResult: () => post(form) });
  props.form = result.data;
  await settle();
}
const approveForm = (t: HTMLElement) => t.querySelector<HTMLFormElement>('form[action="?/approveNode"]')!;
const waitForApprove = async (t: HTMLElement) => { await vi.waitFor(() => expect(approveForm(t)).not.toBeNull()); return approveForm(t); };
const alertsWith = (t: HTMLElement, text: string) => [...t.querySelectorAll('[role=alert]')].filter((a) => (a.textContent ?? '').includes(text));

describe('portal#3144: the refusal outlasts the reload', () => {
  it('node page, 409: still shown after the same-node reload, the button names the new revision and nothing was resubmitted', async () => {
    const { target } = await mountPage();
    const form = await waitForApprove(target);
    revision = 5;
    await press(form, refusal(409, REFUSAL));
    expect(alertsWith(target, REFUSAL)).toHaveLength(1);
    await reload();
    expect(alertsWith(target, REFUSAL)).toHaveLength(1);
    expect(target.querySelector('[data-testid=approval-success]')).toBeNull();
    const again = await waitForApprove(target);
    expect(again.textContent).toContain('5');
  });

  it('question card, 409: still shown in the card after the reload, and nowhere else', async () => {
    asQuestion = true;
    const { target } = await mountPage();
    const form = await waitForApprove(target);
    revision = 5;
    await press(form, refusal(409, REFUSAL));
    await reload();
    expect(target.querySelector('[data-testid=question-approval-error]')?.textContent).toBe(REFUSAL);
    expect(alertsWith(target, REFUSAL)).toHaveLength(1);
  });

  it('node page, 403: still shown after a reload that takes the Approve button away', async () => {
    const { target } = await mountPage();
    const form = await waitForApprove(target);
    approvalState = 'NOT_APPLICABLE';
    await press(form, refusal(403, DENIED));
    await reload();
    await vi.waitFor(() => expect(approveForm(target)).toBeNull());
    expect(alertsWith(target, DENIED)).toHaveLength(1);
  });

  it('a second reload from any other write keeps the refusal too', async () => {
    const { target } = await mountPage();
    const form = await waitForApprove(target);
    await press(form, refusal(409, REFUSAL));
    await reload();
    await reload();
    expect(alertsWith(target, REFUSAL)).toHaveLength(1);
  });

  it('hidden once a later read shows the node approved by someone else', async () => {
    const { target } = await mountPage();
    const form = await waitForApprove(target);
    await press(form, refusal(409, REFUSAL));
    approvalState = 'APPROVED';
    await reload();
    await vi.waitFor(() => expect(alertsWith(target, REFUSAL)).toHaveLength(0));
  });

  it('cleared when the next press starts, and never shown as a success', async () => {
    const { target } = await mountPage();
    const form = await waitForApprove(target);
    await press(form, refusal(409, REFUSAL));
    await reload();
    const second = await waitForApprove(target);
    await press(second, { type: 'failure', status: 409, data: { form: { id: 'approveNode', valid: true, posted: true, errors: {}, data: { _kind: 'approveNode', revision: 4 }, message: { type: 'success', text: 'Revision 4 approved.' } } } } as never);
    expect(alertsWith(target, REFUSAL)).toHaveLength(0);
  });

  it('not carried to another node, and not restored on return', async () => {
    const { target } = await mountPage();
    const form = await waitForApprove(target);
    await press(form, refusal(409, REFUSAL));
    const here = props.data as { node: { id: string } };
    const away = { ...(props.data as object), node: { ...here.node, id: 'other-pk' } };
    props.data = away; props.form = null; await settle();
    expect(alertsWith(target, REFUSAL)).toHaveLength(0);
    props.data = { ...(props.data as object), node: here.node }; await settle();
    expect(alertsWith(target, REFUSAL)).toHaveLength(0);
  });

  it('an unconfirmed outcome (no answer came back) also outlasts the reload, on this node only', async () => {
    const { target } = await mountPage();
    const form = await waitForApprove(target);
    await submitEnhancedWithRawResult(form, { type: 'error', status: 500, error: new TypeError('Failed to fetch') }).catch(() => {});
    await settle();
    expect(alertsWith(target, 'recorded')).toHaveLength(1);
    const text = alertsWith(target, 'recorded')[0].textContent;
    await reload();
    expect(alertsWith(target, 'recorded')).toHaveLength(1);
    expect(alertsWith(target, 'recorded')[0].textContent).toBe(text);
    const here = props.data as { node: { id: string } };
    props.data = { ...(props.data as object), node: { ...here.node, id: 'other-pk' } }; props.form = null; await settle();
    expect(alertsWith(target, 'recorded')).toHaveLength(0);
  });

  it('approved by someone else, then approvable again: the old refusal does not come back', async () => {
    const { target } = await mountPage();
    const form = await waitForApprove(target);
    await press(form, refusal(409, REFUSAL));
    approvalState = 'APPROVED';
    await reload();
    await vi.waitFor(() => expect(alertsWith(target, REFUSAL)).toHaveLength(0));
    approvalState = 'NOT_APPROVED'; revision = 6;
    await reload();
    await waitForApprove(target);
    expect(alertsWith(target, REFUSAL)).toHaveLength(0);
  });

  it('question card: the same alert node carries the refusal through a pending approval re-read, announced once', async () => {
    asQuestion = true;
    const { target } = await mountPage();
    const form = await waitForApprove(target);
    revision = 5;
    await press(form, refusal(409, REFUSAL));
    const before = target.querySelector('[data-testid=question-approval-error]');
    expect(before?.textContent).toBe(REFUSAL);
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const impl = mockRequest.getMockImplementation()!;
    mockRequest.mockImplementation(async (doc: string, ...rest: unknown[]) => { if (doc === NODE_APPROVAL_QUERY) await gate; return impl(doc, ...rest); });
    await reload();
    expect(target.querySelector('[data-testid=question-approval-error]')).toBe(before);
    expect(alertsWith(target, REFUSAL)).toHaveLength(1);
    expect(approveForm(target)).toBeNull();
    release(); await settle();
    await waitForApprove(target);
    expect(target.querySelector('[data-testid=question-approval-error]')).toBe(before);
    expect(alertsWith(target, REFUSAL)).toHaveLength(1);
  });

  it('one press is one POST: the refusal and its reloads send nothing more', async () => {
    const { target } = await mountPage();
    const form = await waitForApprove(target);
    await press(form, refusal(409, REFUSAL));
    expect(posts).toHaveLength(1);
    await reload(); await reload();
    expect(posts).toHaveLength(1);
    expect(alertsWith(target, REFUSAL)).toHaveLength(1);
  });

  it('a second press while one is pending is refused, and the held refusal clears when a press starts', async () => {
    const { target } = await mountPage();
    const form = await waitForApprove(target);
    await press(form, refusal(409, REFUSAL));
    await reload();
    const again = await waitForApprove(target);
    const before = posts.length;
    const finish = await beginEnhanced(again);
    await post(again);
    await settle();
    expect(posts).toHaveLength(before + 1);
    expect(alertsWith(target, REFUSAL)).toHaveLength(0);
    const second = await submitEnhancedWithResult(again, refusal(409, REFUSAL), { update: async () => {}, beforeResult: () => post(again) });
    expect(second.cancelled).toBe(true);
    expect(posts).toHaveLength(before + 1);
    await finish(refusal(409, REFUSAL)); props.form = refusal(409, REFUSAL).data; await settle();
    expect(alertsWith(target, REFUSAL)).toHaveLength(1);
  });

  it('an answer that lands after the reader moved to another node is not shown there', async () => {
    const { target } = await mountPage();
    const form = await waitForApprove(target);
    const finish = await beginEnhanced(form);
    const here = props.data as { node: { id: string } };
    props.data = { ...(props.data as object), node: { ...here.node, id: 'other-pk' } }; props.form = null; await settle();
    await finish(refusal(409, REFUSAL)); await settle();
    expect(alertsWith(target, REFUSAL)).toHaveLength(0);
  });

  it('question card, 409 on a withdrawn question: the card has no Approval block, so the page row shows the refusal', async () => {
    asQuestion = true;
    const { target } = await mountPage();
    const form = await waitForApprove(target);
    questionState = 'WITHDRAWN';
    await press(form, refusal(409, REFUSAL));
    await reload();
    expect(target.querySelector('[data-testid=question-approval]')).toBeNull();
    expect(alertsWith(target, REFUSAL)).toHaveLength(1);
  });

  it('question card on a read-only page offers no Approve, like the page panel', async () => {
    asQuestion = true; canWrite = false;
    const { target } = await mountPage();
    await vi.waitFor(() => expect(target.querySelector('[data-testid=question-approval]')).not.toBeNull());
    expect(approveForm(target)).toBeNull();
  });

  it('a reload that removes write access keeps the refusal and takes Approve away, on the node page and on the card', async () => {
    for (const card of [false, true]) {
      asQuestion = card; canWrite = true;
      const { target, unmount } = await mountPage();
      const form = await waitForApprove(target);
      await press(form, refusal(409, REFUSAL));
      canWrite = false;
      await reload();
      await vi.waitFor(() => expect(approveForm(target)).toBeNull());
      expect(alertsWith(target, REFUSAL)).toHaveLength(1);
      unmount(); mounted.pop();
    }
  });

  it('question card: another question node whose approval is still loading shows nothing of the first node approval', async () => {
    asQuestion = true;
    const { target } = await mountPage();
    await waitForApprove(target);
    const here = props.data as { node: { id: string } };
    props.data = { ...(props.data as object), node: { ...here.node, id: 'other-pk' }, approval: new Promise(() => {}) }; props.form = null; await settle();
    expect(target.querySelector('[data-testid=question-approval]')).toBeNull();
    expect(approveForm(target)).toBeNull();
  });

  it('control: the same deferred transport error, with the reader still on the node, is held through the reload', async () => {
    const { target } = await mountPage();
    const form = await waitForApprove(target);
    const finish = await beginEnhanced(form);
    await (finish as unknown as (r: unknown) => Promise<void>)({ type: 'error', status: 500, error: new TypeError('Failed to fetch') }).catch(() => {});
    await settle();
    await reload();
    expect(alertsWith(target, 'recorded')).toHaveLength(1);
  });
});
