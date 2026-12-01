/**
 * portal#2800 — a node with an edge to a deleted node, or into a memory the
 * caller cannot read, still opens the Edges editor. The editor lists only the
 * edges it can show, says the others stay as they are, and submits a DELTA
 * (hrn:node:hadronmemory.com:specs:cor:api:210:02): the edges the person added and the ids they removed, never
 * the whole set, so an edge to a soft-deleted node cannot be dropped
 * (hrn:node:hadronmemory.com:specs:cor:dmo:010:04). "Deleted" is said only where the server reported it
 * (recoveryEdges); every other missing endpoint keeps the masked wording
 * (hrn:node:hadronmemory.com:specs:cor:api:140:03).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { setStubPage } from '$lib/test/stubs/app-stores';
import { submitEnhancedWithResult } from '$lib/test/stubs/app-forms';
import { NODE_BY_ID_QUERY, NODE_QUERY, NODE_REVISIONS_PAGE_QUERY, RECOVERY_EDGES_QUERY } from '$lib/server/queries';
import { COMMENT_THREADS_QUERY, NODE_COMMENT_SUMMARY_QUERY, SELF_MEMORY_ACCESS_QUERY } from '$lib/server/comments';
// Static imports: the page is large (see form-ids.client.test.ts).
import Page from './+page.svelte';
import { load } from './+page.server';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));
vi.mock('$lib/server/guards', () => ({ requireNonConsumer: vi.fn().mockResolvedValue(undefined) }));

const NODE = {
  id: 'leaf-pk', memoryId: 'mem-A', loc: 'foo', name: 'Foo', revision: 4,
  nodeType: 'info', alias: null, description: null, content: 'body', abstract: null,
  tokens: null, tags: [], seq: null, data: null, properties: null, ownerRepo: null,
  isRunnable: false, createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-10-01T00:00:00Z',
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
  currentNode = NODE;
  mockRequest.mockReset();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  setStubPage('http://localhost/app/memories/mem-A/nodes/leaf-pk', { id: 'mem-A', nodeId: 'leaf-pk' });
  mockRequest.mockImplementation(async (doc: string) => {
    if (doc === NODE_BY_ID_QUERY || doc === NODE_QUERY) return { node: currentNode };
    if (doc === NODE_REVISIONS_PAGE_QUERY) return { nodeRevisionsPage: { items: [], total: 0, hasMore: false } };
    if (doc === COMMENT_THREADS_QUERY) return { commentThreads: { total: 0, items: [] } };
    if (doc === NODE_COMMENT_SUMMARY_QUERY) {
      return { node: { id: 'leaf-pk', revision: 4, memory: { id: 'mem-A', urn: PARENT.graph.urn }, commentSummary: { openThreads: 0, resolvedThreads: 0, comments: 0, viewerOpenThreadId: null } } };
    }
    if (doc === SELF_MEMORY_ACCESS_QUERY) return { effectiveAccess: { canWrite: true, canManage: false } };
    return { memories: { items: [], total: 0 }, node: null, nodeRevisions: [] };
  });
});
let currentNode: typeof NODE = NODE;
const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
});

async function settle() {
  for (let i = 0; i < 10; i++) await tick();
  flushSync();
}

async function loadNode(nodeId: string, parent: typeof PARENT = PARENT) {
  const loaded = (await load({
    params: { id: 'mem-A', nodeId },
    locals: { token: 'tok', user: { id: 'u1' }, impersonation: null },
    url: new URL(`http://localhost/app/memories/mem-A/nodes/${nodeId}?tab=references`),
    parent: vi.fn().mockResolvedValue(parent),
  } as never)) as Record<string, unknown>;
  return { ...parent, ...loaded };
}

async function mountPage(search = '', parent: typeof PARENT = PARENT) {
  const loaded = (await load({
    params: { id: 'mem-A', nodeId: 'leaf-pk' },
    locals: { token: 'tok', user: { id: 'u1' }, impersonation: null },
    url: new URL(`http://localhost/app/memories/mem-A/nodes/leaf-pk${search}`),
    parent: vi.fn().mockResolvedValue(parent),
  } as never)) as Record<string, unknown>;
  const props = reactiveProps<Record<string, unknown>>({ data: { ...parent, ...loaded }, form: null });
  const m = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await settle();
  return Object.assign(m, { props });
}



const LIVE = { id: 'live-pk', loc: 'live', name: 'Live One', memory: { id: 'mem-A', urn: 'hrn:mem:acme.com:mem-a' } };
const WITH_EDGES = {
  ...NODE,
  outgoingEdges: [
    { id: 'e-live', name: 'cites', loc: 'foo:cites', isRunnable: false, target: LIVE },
    { id: 'e-deleted', name: 'old', loc: 'foo:old', isRunnable: false, target: null },
    { id: 'e-masked', name: 'secret', loc: 'foo:secret', isRunnable: false, target: null },
  ],
};
const RECOVERY = [{
  id: 'e-deleted', name: 'old',
  source: { id: 'leaf-pk', urn: 'hrn:node:acme.com:mem-a:foo', loc: 'foo', name: 'Foo', deletedAt: null },
  target: { id: 'gone-pk', urn: 'hrn:node:acme.com:mem-a:gone', loc: 'gone', name: 'Gone Node', deletedAt: '2026-10-19T10:00:00Z' },
}];

beforeEach(() => {
  const base = mockRequest.getMockImplementation()!;
  mockRequest.mockImplementation(async (doc: string, vars?: unknown) => {
    if (doc === RECOVERY_EDGES_QUERY) return { recoveryEdges: { items: RECOVERY, total: RECOVERY.length } };
    return base(doc, vars);
  });
  currentNode = WITH_EDGES as never;
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })));
});
afterEach(() => { vi.unstubAllGlobals(); });

const byText = (t: HTMLElement, sel: string, text: string) =>
  [...t.querySelectorAll<HTMLElement>(sel)].find((e) => e.textContent?.trim() === text);
const editButton = (t: HTMLElement) => byText(t, 'button', 'Edit edges') as HTMLButtonElement;
const payload = (t: HTMLElement) => JSON.parse(t.querySelector<HTMLInputElement>('input[name="edges"]')!.value);

describe('the Edges editor with edges it cannot show (portal#2800)', () => {
  it('opens, and the page does not call the deleted edge an access problem', async () => {
    const { target } = await mountPage('?tab=references');
    expect(editButton(target).disabled).toBe(false);
    expect(target.textContent).not.toMatch(/edge into a memory you can.t access/);
    expect(target.querySelectorAll('[data-testid="edge-endpoint-deleted"]')).toHaveLength(1);
  });

  it('lists only the readable edge, and says the other two stay as they are', async () => {
    const { target } = await mountPage('?tab=references');
    editButton(target).click();
    await settle();
    expect(target.textContent).toContain('Live One');
    expect(target.textContent).not.toContain('Gone Node');
    expect(target.textContent).toMatch(/2 other edges aren.t shown here and stay as they are/);
  });

  it('a removal submits that edge id alone: the hidden edges are in no payload', async () => {
    const { target } = await mountPage('?tab=references');
    editButton(target).click();
    await settle();
    expect(payload(target)).toEqual({ add: [], remove: [] });
    byText(target, 'button', 'Remove')!.click();
    await settle();
    expect(payload(target)).toEqual({ add: [], remove: ['e-live'] });
    expect(JSON.stringify(payload(target))).not.toMatch(/e-deleted|e-masked|gone-pk/);
  });

  it('an added edge submits as an add, with the existing ones left out', async () => {
    const { target } = await mountPage('?tab=references');
    editButton(target).click();
    await settle();
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(new Response(JSON.stringify({ found: true, node: { id: 'new-pk', loc: 'new', name: 'New' } }), { status: 200 }));
    const input = target.querySelector<HTMLInputElement>('#newEdgeTarget')!;
    input.value = 'new';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    byText(target, 'button', '+ Add')!.click();
    await settle();
    expect(payload(target)).toEqual({ add: [{ targetId: 'new-pk', name: null }], remove: [] });
  });

  // A rename has no input of its own: it is the removal of the old row and an add with the new name.
  it('removing an edge and adding its target under a new name submits the old id and the new name', async () => {
    const { target } = await mountPage('?tab=references');
    editButton(target).click();
    await settle();
    byText(target, 'button', 'Remove')!.click();
    await settle();
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(new Response(JSON.stringify({ found: true, node: { id: LIVE.id, loc: LIVE.loc, name: LIVE.name } }), { status: 200 }));
    const input = target.querySelector<HTMLInputElement>('#newEdgeTarget')!;
    input.value = 'live';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const name = target.querySelector<HTMLInputElement>('#newEdgeName')!;
    name.value = 'renamed';
    name.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    byText(target, 'button', '+ Add')!.click();
    await settle();
    expect(payload(target)).toEqual({ add: [{ targetId: 'live-pk', name: 'renamed' }], remove: ['e-live'] });
  });
});

// portal#2834: a save that fails part-way leaves the editor open, and the next save is judged against what the
// server holds, not against what the editor opened with. The action reports what it applied (`edgesApplied`);
// the editor folds that into its baseline and its rows, keeping the person's pending changes.
describe('the editor after a failed save', () => {
  const FORM_ACTION = 'form[action="?/updateEdges"]';
  type Applied = { removed: string[]; added: Array<{ edgeId: string; targetId: string; name: string | null }>; incomplete?: true };
  const failure = (text: string, edgesApplied?: Applied) => ({
    type: 'failure' as const,
    status: 500,
    data: { form: { id: 'edges', valid: true, posted: true, errors: {}, data: { _kind: 'updateEdges', edges: '{"add":[],"remove":[]}' }, message: { type: 'error', text, ...(edgesApplied ? { edgesApplied } : {}) } } },
  });
  const removeButtons = (t: HTMLElement) => [...t.querySelectorAll<HTMLButtonElement>('button')].filter((b) => b.textContent?.trim() === 'Remove');
  async function addRow(t: HTMLElement, found: { id: string; loc: string; name: string }, edgeName = '') {
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(new Response(JSON.stringify({ found: true, node: found }), { status: 200 }));
    const input = t.querySelector<HTMLInputElement>('#newEdgeTarget')!;
    input.value = found.loc;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const name = t.querySelector<HTMLInputElement>('#newEdgeName')!;
    name.value = edgeName;
    name.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    byText(t, 'button', '+ Add')!.click();
    await settle();
  }
  const A = { id: 'a-pk', loc: 'a', name: 'A' };
  const B = { id: 'b-pk', loc: 'b', name: 'B' };
  const C = { id: 'c-pk', loc: 'c', name: 'C' };
  const save = async (m: { target: HTMLElement }, result: ReturnType<typeof failure>) => {
    await submitEnhancedWithResult(m.target.querySelector<HTMLFormElement>(FORM_ACTION)!, result);
    await settle();
  };

  // A was created and B was not. A's row must learn A's edge id, so removing both rows removes A.
  it('removing a row whose edge the failed save created removes that edge', async () => {
    const mt = await mountPage('?tab=references');
    const { target } = mt;
    editButton(target).click();
    await settle();
    await addRow(target, A);
    await addRow(target, B);
    await save(mt, failure('1 of 2 changes saved. boom', { removed: [], added: [{ edgeId: 'e-A', targetId: 'a-pk', name: null }] }));
    // rows: live, A, B. Remove B, then A.
    removeButtons(target)[2].click();
    await settle();
    removeButtons(target)[1].click();
    await settle();
    expect(payload(target)).toEqual({ add: [], remove: ['e-A'] });
  });

  // Nothing was applied, so the edge the person removed and added back is still on the server, untouched.
  it('an edge removed and added back is not deleted or recreated by the retry', async () => {
    const mt = await mountPage('?tab=references');
    const { target } = mt;
    editButton(target).click();
    await settle();
    removeButtons(target)[0].click();
    await settle();
    await addRow(target, { id: LIVE.id, loc: LIVE.loc, name: LIVE.name }, 'cites');
    await addRow(target, C);
    expect(payload(target)).toEqual({ add: [{ targetId: 'c-pk', name: null }], remove: [] });
    await save(mt, failure('Something went wrong on our side.', { removed: [], added: [] }));
    // rows: live (re-added), C. Remove C, then save again: no change at all.
    removeButtons(target)[1].click();
    await settle();
    expect(payload(target)).toEqual({ add: [], remove: [] });
  });

  // The removal landed and the add did not, so the edge is gone and the retry must create it again.
  it('an edge the failed save really removed is created again by the retry', async () => {
    const mt = await mountPage('?tab=references');
    const { target } = mt;
    editButton(target).click();
    await settle();
    removeButtons(target)[0].click();
    await settle();
    await addRow(target, { id: LIVE.id, loc: LIVE.loc, name: LIVE.name }, 'renamed');
    await save(mt, failure('1 of 2 changes saved. boom', { removed: ['e-live'], added: [] }));
    expect(payload(target)).toEqual({ add: [{ targetId: 'live-pk', name: 'renamed' }], remove: [] });
  });

  // The error text itself is superforms' message store, which this lane's stub does not drive; the browser QA leg reads it.
  // No report means the outcome is unknown (the read-back failed, or the POST got no answer): the edge may be gone
  // already, so a removal and its re-add are both sent rather than cancelled to nothing.
  it('after a failure that reports nothing, a removal and its re-add are both sent', async () => {
    const mt = await mountPage('?tab=references');
    const { target } = mt;
    editButton(target).click();
    await settle();
    removeButtons(target)[0].click();
    await settle();
    await addRow(target, { id: LIVE.id, loc: LIVE.loc, name: LIVE.name }, 'cites');
    await save(mt, failure('Something went wrong on our side.'));
    expect(payload(target)).toEqual({ add: [{ targetId: 'live-pk', name: 'cites' }], remove: ['e-live'] });
  });

  // The delete failed, so the edge is still on the node; the read-back says it is held. Nothing to send.
  it('an edge whose removal failed is reported held, and removing then re-adding it sends nothing', async () => {
    const mt = await mountPage('?tab=references');
    const { target } = mt;
    editButton(target).click();
    await settle();
    removeButtons(target)[0].click();
    await settle();
    await addRow(target, { id: LIVE.id, loc: LIVE.loc, name: LIVE.name }, 'cites');
    await save(mt, failure('Something went wrong on our side.', { removed: [], added: [{ edgeId: 'e-live', targetId: 'live-pk', name: 'cites' }] }));
    expect(payload(target)).toEqual({ add: [], remove: [] });
  });

  // A report covers what its own request asked for, so it cannot settle an earlier failure that reported nothing.
  it('an unknown outcome stays unknown until the editor is reopened, whatever a later report says', async () => {
    const mt = await mountPage('?tab=references');
    const { target } = mt;
    editButton(target).click();
    await settle();
    removeButtons(target)[0].click();
    await settle();
    await addRow(target, { id: LIVE.id, loc: LIVE.loc, name: LIVE.name }, 'cites');
    await save(mt, failure('Something went wrong on our side.'));
    await save(mt, failure('Something went wrong on our side.', { removed: [], added: [] }));
    expect(payload(target)).toEqual({ add: [{ targetId: 'live-pk', name: 'cites' }], remove: ['e-live'] });
  });

  // An incomplete report still carries what answered: the created edge's row takes its id, so keeping the row keeps
  // the edge, and removing the row removes it.
  it('an incomplete report still gives a created edge its row, and removing that row removes the edge', async () => {
    const mt = await mountPage('?tab=references');
    const { target } = mt;
    editButton(target).click();
    await settle();
    await addRow(target, A);
    await save(mt, failure('Something went wrong on our side.', { removed: [], added: [{ edgeId: 'e-A', targetId: 'a-pk', name: null }], incomplete: true }));
    expect(payload(target)).toEqual({ add: [], remove: [] });
    removeButtons(target)[1].click();
    await settle();
    expect(payload(target)).toEqual({ add: [], remove: ['e-A'] });
  });

  // Incomplete means a change may have taken effect without an answer, so a removed-and-re-added edge is not cancelled.
  it('an incomplete report keeps a removal and its re-add both sent', async () => {
    const mt = await mountPage('?tab=references');
    const { target } = mt;
    editButton(target).click();
    await settle();
    removeButtons(target)[0].click();
    await settle();
    await addRow(target, { id: LIVE.id, loc: LIVE.loc, name: LIVE.name }, 'cites');
    await save(mt, failure('Something went wrong on our side.', { removed: [], added: [], incomplete: true }));
    expect(payload(target)).toEqual({ add: [{ targetId: 'live-pk', name: 'cites' }], remove: ['e-live'] });
  });

  it('an unknown outcome does not follow the person into the next editing session', async () => {
    const mt = await mountPage('?tab=references');
    const { target } = mt;
    editButton(target).click();
    await settle();
    await save(mt, failure('Something went wrong on our side.'));
    byText(target, 'button', 'Cancel')!.click();
    await settle();
    editButton(target).click();
    await settle();
    removeButtons(target)[0].click();
    await settle();
    await addRow(target, { id: LIVE.id, loc: LIVE.loc, name: LIVE.name }, 'cites');
    expect(payload(target)).toEqual({ add: [], remove: [] });
  });

  it('a full failure keeps the editor open and keeps the pending change, without saying Edges saved', async () => {
    const mt = await mountPage('?tab=references');
    const { target } = mt;
    editButton(target).click();
    await settle();
    await addRow(target, A);
    await save(mt, failure('Something went wrong on our side.', { removed: [], added: [] }));
    expect(target.querySelector('#newEdgeTarget')).not.toBeNull();
    expect(target.textContent).not.toContain('Edges saved.');
    expect(payload(target)).toEqual({ add: [{ targetId: 'a-pk', name: null }], remove: [] });
  });

  it('removing an edge the person really removes still deletes it after a failure', async () => {
    const mt = await mountPage('?tab=references');
    const { target } = mt;
    editButton(target).click();
    await settle();
    await addRow(target, A);
    await save(mt, failure('Something went wrong on our side.', { removed: [], added: [] }));
    removeButtons(target)[0].click();
    await settle();
    expect(payload(target)).toEqual({ add: [{ targetId: 'a-pk', name: null }], remove: ['e-live'] });
  });
});

// A save that succeeds closes the editor, and the next one opens on the node's edges as they are then, so a
// removed edge added back after a save is judged against that fresh baseline and not cancelled.
describe('the editor after a successful save', () => {
  it('closes, and reopens on a fresh baseline', async () => {
    const { target } = await mountPage('?tab=references');
    editButton(target).click();
    await settle();
    byText(target, 'button', 'Remove')!.click();
    await settle();
    expect(payload(target)).toEqual({ add: [], remove: ['e-live'] });
    await submitEnhancedWithResult(
      target.querySelector<HTMLFormElement>('form[action="?/updateEdges"]')!,
      { type: 'success', status: 200, data: { form: { id: 'edges', valid: true, posted: true, errors: {}, data: { _kind: 'updateEdges', edges: '{"add":[],"remove":[]}' }, message: { type: 'success', text: 'Edges saved.' } } } },
    );
    await settle();
    expect(target.querySelector('#newEdgeTarget')).toBeNull();
    editButton(target).click();
    await settle();
    expect(payload(target)).toEqual({ add: [], remove: [] });
  });
});

// The save reads each outgoing edge's id (to own removals) and name (to dedupe adds) from this query; a mock
// would not notice if either were dropped from its selection.
describe('the node read the edge save judges against', () => {
  it('selects id and name on outgoingEdges', () => {
    const block = NODE_BY_ID_QUERY.match(/outgoingEdges\s*\{([^}]*)\{?/);
    expect(block, 'outgoingEdges selection').not.toBeNull();
    expect(block![1]).toMatch(/\bid\b/);
    expect(block![1]).toMatch(/\bname\b/);
  });
});
