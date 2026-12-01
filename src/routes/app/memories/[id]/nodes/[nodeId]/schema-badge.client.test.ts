/**
 * hadron-portal#2837: node detail checks this node's schema on click and shows its SCHEMA
 * findings, through the real load, action and page. Scanning only on click is Eden's ruling
 * on review finding F1 (2026-12-01): validateMemory scans the whole memory.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { setStubPage } from '$lib/test/stubs/app-stores';
import { actionResultOf, kitAppliedResults, resetKitAppliedResults, submitEnhancedDeferred } from '$lib/test/stubs/app-forms';
import { NODE_BY_ID_QUERY, NODE_QUERY, NODE_REVISIONS_PAGE_QUERY, NODE_SCHEMA_TARGET_QUERY, VALIDATE_MEMORY_QUERY } from '$lib/server/queries';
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
const f = (kind: string, nodeId: string, detail: string) => ({ kind, nodeId, nodeLoc: 'foo', nodeUrn: null, detail });
const report = (over: Record<string, unknown> = {}) => ({ ok: false, nodesChecked: 2, totalFindings: 0, totalInformational: 0, truncated: false, findings: [], skippedChecks: [], ...over });

let node: Record<string, unknown> = NODE;
let answer: () => unknown = () => report();
/** What the server holds for the route's node when the action reads it, one entry per read. */
let saved: Array<Record<string, unknown> | null> = [];
const target = (over: Record<string, unknown> = {}) => ({ id: 'leaf-pk', memoryId: 'mem-A', objectType: 'competitor', revision: 4, memory: { schema: { objectTypes: {} } }, ...over });
beforeEach(() => {
  node = NODE;
  saved = [];
  answer = () => report();
  mockRequest.mockReset();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  setStubPage('http://localhost/app/memories/mem-A/nodes/leaf-pk', { id: 'mem-A', nodeId: 'leaf-pk' });
  mockRequest.mockImplementation(async (doc: string) => {
    if (doc === VALIDATE_MEMORY_QUERY) return { validateMemory: answer() };
    if (doc === NODE_BY_ID_QUERY || doc === NODE_QUERY) return { node };
    if (doc === NODE_SCHEMA_TARGET_QUERY) return { node: saved.length ? saved.shift() : target() };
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
const scans = () => mockRequest.mock.calls.filter(([d]) => d === VALIDATE_MEMORY_QUERY);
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

describe('node detail schema check (#2837)', () => {
  it('offers Check schema and scans nothing until it is clicked', async () => {
    const { target } = await mountPage();
    expect(button(target)?.textContent?.trim()).toBe('Check schema');
    expect(scans()).toHaveLength(0);
    expect(badge(target)).toBeNull();
    expect(clean(target)).toBeNull();
  });

  it("shows kind and detail for this node's SCHEMA finding, escaped", async () => {
    answer = () => report({ totalFindings: 1, findings: [f('SCHEMA', 'leaf-pk', 'missing required field <img> "name"')] });
    const { target } = await mountPage();
    await check(target);
    expect(badge(target)?.textContent).toContain('Schema violation');
    expect(badge(target)?.textContent).toContain('missing required field <img> "name"');
    expect(badge(target)?.querySelector('img')).toBeNull();
    expect(clean(target)).toBeNull();
    expect(scans()).toHaveLength(1);
    expect(scans()[0]![1]).toEqual({ memoryRef: 'mem-A', limit: 1000 });
  });

  // Eden, 2026-11-30: the server's read gate decides, so every reader gets the check.
  it('serves a reader who is neither owner nor org admin', async () => {
    answer = () => report({ totalFindings: 1, findings: [f('SCHEMA', 'leaf-pk', 'missing field')] });
    const { target } = await mountPage('MEMBER');
    await check(target);
    expect(badge(target)?.textContent).toContain('missing field');
  });

  it.each(['BROKEN_REF', 'SPARSE', 'STALE_ABSTRACT', 'EMBED_FAILED', 'INDEX_TRUNCATED', 'GIT_MIRROR_FAILED'])('does not badge a %s finding', async (kind) => {
    answer = () => report({ totalFindings: 1, findings: [f(kind, 'leaf-pk', 'other kind')] });
    const { target } = await mountPage();
    await check(target);
    expect(scans()).toHaveLength(1);
    expect(badge(target)).toBeNull();
    expect(target.textContent).not.toContain('other kind');
  });

  it("does not badge another node's SCHEMA finding, and says none was found", async () => {
    answer = () => report({ totalFindings: 1, findings: [f('SCHEMA', 'other-pk', 'not mine')] });
    const { target } = await mountPage();
    await check(target);
    expect(badge(target)).toBeNull();
    expect(unknownNote(target)).toBeNull();
    expect(clean(target)?.textContent?.trim()).toBe('No schema violation found.');
  });

  it('says the check was incomplete when a capped list may have dropped this node', async () => {
    answer = () => report({ totalFindings: 1500, truncated: true, findings: [f('SCHEMA', 'other-pk', 'x')] });
    const { target } = await mountPage();
    await check(target);
    expect(badge(target)).toBeNull();
    expect(clean(target)).toBeNull();
    expect(unknownNote(target)?.textContent).toContain('1 of 1500 problems');
  });

  it('says the schema check did not run, with its reason', async () => {
    answer = () => report({ skippedChecks: [{ check: 'SCHEMA', reason: 'schema unreadable' }] });
    const { target } = await mountPage();
    await check(target);
    expect(unknownNote(target)?.textContent).toContain('schema unreadable');
    expect(clean(target)).toBeNull();
  });

  it('shows the refusal verbatim', async () => {
    answer = () => { throw { response: { errors: [{ message: 'Memory not found: mem-A', extensions: { code: 'MEMORY_NOT_FOUND' } }] } }; };
    const { target } = await mountPage();
    await check(target);
    expect(unknownNote(target)?.textContent?.trim()).toBe('Memory not found: mem-A');
    expect(clean(target)).toBeNull();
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

  // Blind delta F1: the route names the node; nothing the browser posts picks another.
  it("checks the route's node, whatever node id is posted", async () => {
    answer = () => report({ totalFindings: 1, findings: [f('SCHEMA', 'other-pk', 'not mine')] });
    const { target: page } = await mountPage();
    const posted = document.createElement('input');
    posted.name = 'nodeId';
    posted.value = 'other-pk';
    formOf(page)!.append(posted);
    await check(page);
    expect(badge(page)).toBeNull();
    expect(clean(page)).not.toBeNull();
    expect(mockRequest.mock.calls.filter(([d]) => d === NODE_SCHEMA_TARGET_QUERY)[0]![1]).toEqual({ ref: 'leaf-pk' });
  });

  it.each([
    ['is gone', null, "couldn't be checked"],
    ["is not in the route's memory", target({ memoryId: 'mem-B' }), "couldn't be checked"],
    ['lost its object type', target({ objectType: ' ' }), "couldn't be checked"],
    ['is in a memory that lost its schema', target({ memory: { schema: null } }), "couldn't be checked"],
    // Blind delta F2: a result is about the saved node, so a newer save is not shown under an older page.
    ['was saved again since the page loaded', target({ revision: 5 }), 'changed since the page loaded'],
  ])('refuses, without scanning, a node that %s', async (_name, held, said) => {
    saved = [held];
    const { target: page } = await mountPage();
    await check(page);
    expect(scans()).toHaveLength(0);
    expect(clean(page)).toBeNull();
    expect(unknownNote(page)?.textContent).toContain(said);
  });

  it.each([
    ['saved again', target({ revision: 5 }), 'changed since the page loaded'],
    ['deleted', null, "couldn't be checked"],
    // Blind delta 2, F2: the second read must be the same node under the same schema.
    ['replaced by another at the same revision', target({ id: 'other-pk' }), 'changed since the page loaded'],
    ['moved to another memory', target({ memoryId: 'mem-B' }), 'changed since the page loaded'],
    ['left without a schema', target({ memory: { schema: null } }), 'changed since the page loaded'],
    ['put under a different schema', target({ memory: { schema: { objectTypes: { other: {} } } } }), 'changed since the page loaded'],
  ])('shows no result for a node %s during the scan', async (_name, held, said) => {
    saved = [target(), held];
    answer = () => report({ totalFindings: 1, findings: [f('SCHEMA', 'leaf-pk', 'newer detail')] });
    const { target: page } = await mountPage();
    await check(page);
    expect(scans()).toHaveLength(1);
    expect(badge(page)).toBeNull();
    expect(clean(page)).toBeNull();
    expect(unknownNote(page)?.textContent).toContain(said);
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
    answer = () => report({ totalFindings: 1, findings: [f('SCHEMA', 'leaf-pk', 'stale detail')] });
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
    expect(scans()).toHaveLength(0);
  });
});
