/** hadron-portal#2837: node detail shows this node's SCHEMA findings, through the real load and page. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { setStubPage } from '$lib/test/stubs/app-stores';
import { NODE_BY_ID_QUERY, NODE_QUERY, NODE_REVISIONS_PAGE_QUERY, VALIDATE_MEMORY_QUERY } from '$lib/server/queries';
import Page from './+page.svelte';
import { load } from './+page.server';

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
beforeEach(() => {
  node = NODE;
  answer = () => report();
  mockRequest.mockReset();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  setStubPage('http://localhost/app/memories/mem-A/nodes/leaf-pk', { id: 'mem-A', nodeId: 'leaf-pk' });
  mockRequest.mockImplementation(async (doc: string) => {
    if (doc === VALIDATE_MEMORY_QUERY) return { validateMemory: answer() };
    if (doc === NODE_BY_ID_QUERY || doc === NODE_QUERY) return { node };
    if (doc === NODE_REVISIONS_PAGE_QUERY) return { nodeRevisionsPage: { items: [], total: 0, hasMore: false } };
    return { memories: { items: [], total: 0 }, node: null, nodeRevisions: [] };
  });
});
const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); });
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
const scans = () => mockRequest.mock.calls.filter(([d]) => d === VALIDATE_MEMORY_QUERY);

describe('node detail schema-conformance badge (#2837)', () => {
  it("shows kind and detail for this node's SCHEMA finding, escaped", async () => {
    answer = () => report({ totalFindings: 1, findings: [f('SCHEMA', 'leaf-pk', 'missing required field <img> "name"')] });
    const { target } = await mountPage();
    expect(badge(target)?.textContent).toContain('Schema violation');
    expect(badge(target)?.textContent).toContain('missing required field <img> "name"');
    expect(badge(target)?.querySelector('img')).toBeNull();
    expect(scans()).toHaveLength(1);
    expect(scans()[0]![1]).toEqual({ memoryRef: 'mem-A', limit: 1000 });
  });

  it.each(['BROKEN_REF', 'SPARSE', 'STALE_ABSTRACT', 'EMBED_FAILED', 'INDEX_TRUNCATED', 'GIT_MIRROR_FAILED'])('does not badge a %s finding', async (kind) => {
    answer = () => report({ totalFindings: 1, findings: [f(kind, 'leaf-pk', 'other kind')] });
    const { target } = await mountPage();
    expect(scans()).toHaveLength(1);
    expect(badge(target)).toBeNull();
    expect(target.textContent).not.toContain('other kind');
  });

  it("does not badge another node's SCHEMA finding", async () => {
    answer = () => report({ totalFindings: 1, findings: [f('SCHEMA', 'other-pk', 'not mine')] });
    const { target } = await mountPage();
    expect(badge(target)).toBeNull();
    expect(unknownNote(target)).toBeNull();
  });

  it("drops the previous node's badge while the next check is still pending", async () => {
    answer = () => report({ totalFindings: 1, findings: [f('SCHEMA', 'leaf-pk', 'stale detail')] });
    const { target, props } = await mountPage();
    expect(badge(target)?.textContent).toContain('stale detail');
    props.data = { ...(props.data as Record<string, unknown>), schemaConformance: new Promise(() => {}) };
    await settle();
    expect(badge(target)).toBeNull();
  });

  it('says the check was incomplete when a capped list may have dropped this node', async () => {
    answer = () => report({ totalFindings: 1500, truncated: true, findings: [f('SCHEMA', 'other-pk', 'x')] });
    const { target } = await mountPage();
    expect(badge(target)).toBeNull();
    expect(unknownNote(target)?.textContent).toContain('1 of 1500 problems');
  });

  it('says the schema check did not run, with its reason', async () => {
    answer = () => report({ skippedChecks: [{ check: 'SCHEMA', reason: 'schema unreadable' }] });
    const { target } = await mountPage();
    expect(unknownNote(target)?.textContent).toContain('schema unreadable');
  });

  it('a failed check is said, without the server text', async () => {
    answer = () => { throw new Error('socket hang up at 10.0.0.1'); };
    const { target } = await mountPage();
    expect(unknownNote(target)?.textContent).toContain("couldn't be checked");
    expect(target.textContent).not.toContain('socket hang up');
  });

  // Eden, 2026-11-30: the server's read gate decides, so every reader gets the badge.
  it('badges the node for a reader who is neither owner nor org admin', async () => {
    answer = () => report({ totalFindings: 1, findings: [f('SCHEMA', 'leaf-pk', 'missing field')] });
    const { target } = await mountPage('MEMBER');
    expect(badge(target)?.textContent).toContain('missing field');
  });

  it.each([
    ['a memory with no schema', { ...graph, schema: null }, NODE],
    ['a node with no object type', graph, { ...NODE, objectType: null }],
  ])('never scans for %s, which cannot violate one', async (_name, g, n) => {
    node = n;
    const { target } = await mountPage('ADMIN', g);
    expect(scans()).toHaveLength(0);
    expect(unknownNote(target)).toBeNull();
  });
});
