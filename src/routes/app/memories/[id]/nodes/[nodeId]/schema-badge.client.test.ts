/**
 * hadron-portal#2837, #2891: node detail checks this node's schema on click, through the
 * real load, action and page. The verdict is the server's `checkNodeSchema`; one saved-node
 * read after it says whether the verdict is about the node on screen.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { setStubPage } from '$lib/test/stubs/app-stores';
import { actionResultOf, kitAppliedResults, resetKitAppliedResults, submitEnhancedDeferred } from '$lib/test/stubs/app-forms';
import { NODE_BY_ID_QUERY, NODE_QUERY, NODE_REVISIONS_PAGE_QUERY, NODE_SCHEMA_CHECK_QUERY, NODE_SCHEMA_TARGET_QUERY, VALIDATE_MEMORY_QUERY } from '$lib/server/queries';
import Page from './+page.svelte';
import { actions, load } from './+page.server';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));
vi.mock('$lib/server/guards', () => ({ requireNonConsumer: vi.fn().mockResolvedValue(undefined) }));

const NODE = {
  id: 'leaf-pk', memoryId: 'mem-A', loc: 'foo', name: 'Typed node', revision: 4, objectType: 'competitor',
  nodeType: 'info', alias: null, description: null, content: 'body', abstract: null,
  tokens: null, tags: [], seq: null, data: null, properties: {}, ownerRepo: null,
  isRunnable: false, createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-10-01T00:00:00Z',
  outgoingEdges: [], incomingEdges: [],
  memory: { id: 'mem-A', urn: 'hrn:mem:acme.com:mem-a', name: 'Mem A', appId: null },
};
const graph = { id: 'mem-A', urn: 'hrn:mem:acme.com:mem-a', name: 'Mem A', class: 'knowledge', isEncrypted: false, organizationId: 'org-1', schema: { objectTypes: {} } };
const parent = (role: 'ADMIN' | 'MEMBER', g: Record<string, unknown> = graph) => ({
  graph: g, isConsumerMode: false, activeOrgId: 'org-1', user: { id: 'u1', roles: [] },
  org: { id: 'org-1', name: 'Acme', urn: 'hrn:org:acme.com', members: [{ id: 'm', role, user: { id: 'u1' } }] },
  orgReadFailed: false, canManageMemory: role === 'ADMIN', canWriteMemory: true, impersonation: null,
});
const verdict = (over: Record<string, unknown> = {}) => ({ nodeId: 'leaf-pk', status: 'CONFORMS', violation: null, notApplicableReason: null, ...over });

let node: Record<string, unknown> = NODE;
let answer: () => unknown = () => verdict();
/** What the server holds for the route's node when the action reads it after the check. */
let saved: Record<string, unknown> | null = null;
const target = (over: Record<string, unknown> = {}) => ({ id: 'leaf-pk', memoryId: 'mem-A', revision: 4, ...over });
beforeEach(() => {
  node = NODE;
  saved = target();
  answer = () => verdict();
  mockRequest.mockReset();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  setStubPage('http://localhost/app/memories/mem-A/nodes/leaf-pk', { id: 'mem-A', nodeId: 'leaf-pk' });
  mockRequest.mockImplementation(async (doc: string) => {
    if (doc === NODE_SCHEMA_CHECK_QUERY) return { checkNodeSchema: answer() };
    if (doc === NODE_BY_ID_QUERY || doc === NODE_QUERY) return { node };
    if (doc === NODE_SCHEMA_TARGET_QUERY) return { node: saved };
    if (doc === NODE_REVISIONS_PAGE_QUERY) return { nodeRevisionsPage: { items: [], total: 0, hasMore: false } };
    return { memories: { items: [], total: 0 }, node: null, nodeRevisions: [] };
  });
});
const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  resetKitAppliedResults();
});
const settle = async () => { for (let i = 0; i < 10; i++) await tick(); flushSync(); };

async function mountPage(role: 'ADMIN' | 'MEMBER' = 'ADMIN', g: Record<string, unknown> = graph) {
  const p = parent(role, g);
  const loaded = (await load({
    params: { id: 'mem-A', nodeId: 'leaf-pk' },
    locals: { token: 'tok', user: { id: 'u1' }, impersonation: null },
    url: new URL('http://localhost/app/memories/mem-A/nodes/leaf-pk'),
    parent: vi.fn().mockResolvedValue(p),
  } as never)) as Record<string, unknown>;
  const props = reactiveProps<Record<string, unknown>>({ data: { ...p, ...loaded }, form: null });
  const m = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await settle();
  return m;
}
const badge = (t: HTMLElement) => t.querySelector<HTMLElement>('[data-testid="node-schema-violation"]');
const unknownNote = (t: HTMLElement) => t.querySelector<HTMLElement>('[data-testid="node-schema-unchecked"]');
const clean = (t: HTMLElement) => t.querySelector<HTMLElement>('[data-testid="node-schema-clean"]');
const calls = (doc: string) => mockRequest.mock.calls.filter(([d]) => d === doc);
const checks = () => calls(NODE_SCHEMA_CHECK_QUERY);
const scans = () => calls(VALIDATE_MEMORY_QUERY);
const gqlError = (code: string, message: string) => () => { throw { response: { errors: [{ message, extensions: { code } }] } }; };
const UNAVAILABLE = "Schema conformance couldn't be checked.";
const CHANGED = 'This node changed since the page loaded. Reload the page to check it.';
const formOf = (t: HTMLElement) => t.querySelector<HTMLFormElement>('form[action="?/checkSchema"]');
const button = (t: HTMLElement) => formOf(t)?.querySelector('button') ?? null;

/** What the route's action answers for this form, as kit would hand it to the page. */
async function answerFor(form: HTMLFormElement) {
  const run = (actions as Record<string, (e: never) => Promise<unknown>>).checkSchema;
  expect(run, 'the node route has a checkSchema action').toBeTypeOf('function');
  const request = new Request('http://localhost', { method: 'POST', body: new URLSearchParams(new FormData(form) as never) });
  return actionResultOf((await run!({ request, params: { id: 'mem-A', nodeId: 'leaf-pk' }, locals: { token: 'tok' } } as never)) as Record<string, unknown>);
}
async function check(t: HTMLElement) {
  const form = formOf(t);
  expect(form, 'the page offers Check schema').not.toBeNull();
  const submitted = await submitEnhancedDeferred(form!);
  await submitted.finish(await answerFor(form!));
  await settle();
}

describe('node detail schema check (#2837, #2891)', () => {
  it('offers Check schema and checks nothing until it is clicked', async () => {
    const { target } = await mountPage();
    expect(button(target)?.textContent?.trim()).toBe('Check schema');
    expect(checks()).toHaveLength(0);
    expect(badge(target)).toBeNull();
    expect(clean(target)).toBeNull();
  });

  // #2891 acceptance 1.
  it("calls checkNodeSchema with the route's node, then reads it once, and never validateMemory", async () => {
    const { target: page } = await mountPage();
    mockRequest.mockClear();
    const posted = document.createElement('input');
    posted.name = 'nodeId';
    posted.value = 'other-pk';
    formOf(page)!.append(posted);
    await check(page);
    expect(mockRequest.mock.calls).toEqual([
      [NODE_SCHEMA_CHECK_QUERY, { nodeRef: 'leaf-pk' }],
      [NODE_SCHEMA_TARGET_QUERY, { ref: 'leaf-pk' }],
    ]);
    expect(clean(page)).not.toBeNull();
  });

  it('says it could not check, without validateMemory, when the server lacks the query', async () => {
    answer = gqlError('GRAPHQL_VALIDATION_FAILED', 'Cannot query field "checkNodeSchema" on type "Query".');
    const { target } = await mountPage();
    await check(target);
    expect(unknownNote(target)?.textContent?.trim()).toBe(UNAVAILABLE);
    expect(checks()).toHaveLength(1);
    expect(scans()).toHaveLength(0);
    expect(clean(target)).toBeNull();
  });

  // #2891 acceptance 2.
  it('says no violation was found for CONFORMS', async () => {
    const { target } = await mountPage();
    await check(target);
    expect(clean(target)?.textContent?.trim()).toBe('No schema violation found.');
    expect(badge(target)).toBeNull();
    expect(unknownNote(target)).toBeNull();
  });

  it("shows the server's violation, escaped", async () => {
    answer = () => verdict({ status: 'VIOLATES', violation: 'missing required field <img> "name"' });
    const { target } = await mountPage();
    await check(target);
    expect(badge(target)?.textContent?.replace(/\s+/g, ' ').trim()).toBe('Schema violation: missing required field <img> "name"');
    expect(badge(target)?.querySelector('img')).toBeNull();
    expect(clean(target)).toBeNull();
  });

  // Eden, 2026-11-30: the server's read gate decides, so every reader gets the check.
  it('serves a reader who is neither owner nor org admin', async () => {
    answer = () => verdict({ status: 'VIOLATES', violation: 'missing field' });
    const { target } = await mountPage('MEMBER');
    await check(target);
    expect(badge(target)?.textContent).toContain('missing field');
  });

  it.each([
    ['NO_MEMORY_SCHEMA', 'The schema check did not run: this memory has no schema.'],
    ['NO_OBJECT_TYPE', 'The schema check did not run: this node has no object type.'],
  ])('never reads NOT_APPLICABLE (%s) as conforming', async (notApplicableReason, said) => {
    answer = () => verdict({ status: 'NOT_APPLICABLE', notApplicableReason });
    const { target } = await mountPage();
    await check(target);
    expect(unknownNote(target)?.textContent?.trim()).toBe(said);
    expect(clean(target)).toBeNull();
    expect(badge(target)).toBeNull();
  });

  it.each([
    ['a status this build does not know', { status: 'PARTIAL' }],
    ['NOT_APPLICABLE with an unknown reason', { status: 'NOT_APPLICABLE', notApplicableReason: 'NEW_REASON' }],
    ['VIOLATES with no violation', { status: 'VIOLATES', violation: null }],
  ])('shows no result for %s', async (_name, over) => {
    answer = () => verdict(over);
    const { target } = await mountPage();
    await check(target);
    expect(unknownNote(target)?.textContent?.trim()).toBe(UNAVAILABLE);
    expect(clean(target)).toBeNull();
    expect(badge(target)).toBeNull();
  });

  // #2891 acceptance 3.
  it.each([
    ['saved again', target({ revision: 5 }), CHANGED],
    ['not the node the check named', target({ id: 'other-pk' }), CHANGED],
    ['gone', null, UNAVAILABLE],
    ["no longer in the route's memory", target({ memoryId: 'mem-B' }), UNAVAILABLE],
  ])('shows no result when the node read after the check is %s', async (_name, held, said) => {
    saved = held;
    answer = () => verdict({ status: 'VIOLATES', violation: 'newer detail' });
    const { target: page } = await mountPage();
    await check(page);
    expect(checks()).toHaveLength(1);
    expect(badge(page)).toBeNull();
    expect(clean(page)).toBeNull();
    expect(unknownNote(page)?.textContent?.trim()).toBe(said);
  });

  // #2891 acceptance 4.
  it("shows NODE_NOT_FOUND's sentence verbatim, as a 404", async () => {
    answer = gqlError('NODE_NOT_FOUND', 'Node not found');
    const { target } = await mountPage();
    expect(await answerFor(formOf(target)!)).toMatchObject({ type: 'failure', status: 404 });
    await check(target);
    expect(unknownNote(target)?.textContent?.trim()).toBe('Node not found');
    expect(clean(target)).toBeNull();
    expect(badge(target)).toBeNull();
  });

  it('a failed check is said, without the server text', async () => {
    answer = () => { throw new Error('socket hang up at 10.0.0.1'); };
    const { target } = await mountPage();
    await check(target);
    expect(unknownNote(target)?.textContent).toContain("couldn't be checked");
    expect(target.textContent).not.toContain('socket hang up');
  });

  it('a request that never got an answer is said too', async () => {
    const { target } = await mountPage();
    const submitted = await submitEnhancedDeferred(formOf(target)!);
    await submitted.finish({ type: 'error', error: new Error('offline') } as never);
    await settle();
    expect(unknownNote(target)?.textContent).toContain("couldn't be checked");
    expect(button(target)?.disabled).toBe(false);
  });

  it("follows the action's redirect (an expired session)", async () => {
    const { target } = await mountPage();
    const submitted = await submitEnhancedDeferred(formOf(target)!);
    const redirect = { type: 'redirect', status: 303, location: '/signin' };
    await submitted.finish(redirect as never);
    expect(kitAppliedResults).toEqual([redirect]);
  });

  it('a late redirect from a node the reader left does not move them', async () => {
    const { target, props } = await mountPage();
    const late = await submitEnhancedDeferred(formOf(target)!);
    const data = props.data as Record<string, unknown>;
    props.data = { ...data, node: { ...(data.node as object), id: 'next-pk' } };
    await settle();
    await late.finish({ type: 'redirect', status: 303, location: '/signin' } as never);
    expect(kitAppliedResults).toEqual([]);
  });

  it('the action refuses a request that names no shown revision, without reading', async () => {
    const run = (actions as Record<string, (e: never) => Promise<unknown>>).checkSchema;
    expect(run).toBeTypeOf('function');
    const request = new Request('http://localhost', { method: 'POST', body: new URLSearchParams() });
    const r = (await run!({ request, params: { id: 'mem-A', nodeId: 'leaf-pk' }, locals: { token: 'tok' } } as never)) as { status?: number };
    expect(r.status).toBe(400);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('keeps the button disabled for a page with no revision to ask about', async () => {
    node = { ...NODE, revision: null };
    const { target: page } = await mountPage();
    expect(button(page)?.disabled).toBe(true);
  });

  it('disables the button while the check runs', async () => {
    const { target } = await mountPage();
    await submitEnhancedDeferred(formOf(target)!);
    await settle();
    expect(button(target)?.disabled).toBe(true);
  });

  it.each([
    ['another node', { id: 'next-pk' }],
    ['a new revision of this node', { revision: 5, updatedAt: '2026-10-02T00:00:00Z' }],
  ])('drops a shown result, and a late one, on %s', async (_name, change) => {
    answer = () => verdict({ status: 'VIOLATES', violation: 'stale detail' });
    const { target, props } = await mountPage();
    await check(target);
    expect(badge(target)?.textContent).toContain('stale detail');
    const late = await submitEnhancedDeferred(formOf(target)!);
    const lateResult = await answerFor(formOf(target)!);
    const data = props.data as Record<string, unknown>;
    props.data = { ...data, node: { ...(data.node as object), ...change } };
    await settle();
    expect(badge(target)).toBeNull();
    expect(button(target)?.disabled).toBe(false);
    await late.finish(lateResult);
    await settle();
    expect(badge(target)).toBeNull();
  });

  it.each([
    ['a memory with no schema', { ...graph, schema: null }, NODE],
    ['a node with no object type', graph, { ...NODE, objectType: null }],
  ])('offers no check for %s, which cannot violate one', async (_name, g, n) => {
    node = n;
    const { target } = await mountPage('ADMIN', g);
    expect(formOf(target)).toBeNull();
    expect(checks()).toHaveLength(0);
  });
});
