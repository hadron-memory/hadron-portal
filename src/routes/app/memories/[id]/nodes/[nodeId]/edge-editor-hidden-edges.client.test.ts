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
import { page, setStubPage } from '$lib/test/stubs/app-stores';
import { submitEnhanced, submitEnhancedDeferred, submitEnhancedWithRawResult, submitEnhancedWithResult } from '$lib/test/stubs/app-forms';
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

const saveButton = (t: HTMLElement) => t.querySelector<HTMLButtonElement>('form[action="?/updateEdges"] button[type="submit"]')!;
const reloadButton = (t: HTMLElement) => byText(t, 'button', 'Reload edges') as HTMLButtonElement | undefined;

// portal#2834: a save that fails part-way leaves the editor open, and the next save is judged against what the
// server holds, not against what the editor opened with. The action reports what it applied (`edgesApplied`);
// the editor folds that into its baseline and its rows, keeping the person's pending changes.
describe('the editor after a failed save', () => {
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

  // The delete failed, so the edge is still on the node; the read-back says it is held, and that the other add
  // landed. The held edge is not sent again, and the created one's row takes its id.
  it('an edge whose removal failed is reported held, and an add that landed gives its row the edge id', async () => {
    const mt = await mountPage('?tab=references');
    const { target } = mt;
    editButton(target).click();
    await settle();
    removeButtons(target)[0].click();
    await settle();
    await addRow(target, { id: LIVE.id, loc: LIVE.loc, name: LIVE.name }, 'cites');
    await addRow(target, A);
    await save(mt, failure('Something went wrong on our side.', { removed: [], added: [
      { edgeId: 'e-live', targetId: 'live-pk', name: 'cites' },
      { edgeId: 'e-A', targetId: 'a-pk', name: null },
    ] }));
    expect(payload(target)).toEqual({ add: [], remove: [] });
    // rows: live (re-added), A.
    removeButtons(target)[1].click();
    await settle();
    expect(payload(target)).toEqual({ add: [], remove: ['e-A'] });
  });

  // A complete report says where the node stands, so the next save is offered straight away.
  it('a failure with a complete report leaves Save offered and asks for no reload', async () => {
    const mt = await mountPage('?tab=references');
    const { target } = mt;
    editButton(target).click();
    await settle();
    await addRow(target, A);
    await save(mt, failure('Something went wrong on our side.', { removed: [], added: [] }));
    expect(saveButton(target).disabled).toBe(false);
    expect(reloadButton(target)).toBeUndefined();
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
    // portal#2936: the page data has not reloaded, so the reopen reads the node's edges as they are now.
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockImplementation(async (url: string) =>
      new Response(String(url).startsWith('/api/nodes/edges') ? JSON.stringify({ edges: WITH_EDGES.outgoingEdges.slice(1) }) : '{}', { status: 200 }));
    editButton(target).click();
    await settle();
    expect(target.querySelector('#newEdgeTarget')).not.toBeNull();
    expect(payload(target)).toEqual({ add: [], remove: [] });
  });
});

// portal#2932: a successful save is followed by a reload of the page data, and superforms rebinds the form to the
// freshly loaded one, whose `edges` is the seeded full list (`+page.server.ts`). The editor's own delta is written
// into the form by an effect that runs only when the delta changes, so a reload that lands AFTER a reopened editor
// wrote its delta left the stale list in the form: Save then failed the client check ("Edges must be a change
// with add and remove lists") and sent nothing. Timing-free: the test lands the reload where it wants it.
describe('a page reload while the Edges editor is open (portal#2932)', () => {
  const SEEDED = JSON.stringify([{ targetId: 'live-pk', name: 'cites' }]);
  const hidden = (t: HTMLElement) => t.querySelector<HTMLInputElement>('input[name="edges"]')!.value;
  // What the load answers after a save: the seeded form, a NEW object, carrying the full list.
  const reload = async (mt: { props: Record<string, unknown> }) => {
    const seeded = { ...((mt.props.data as { edgesForm: object }).edgesForm), valid: true, posted: false, errors: {}, data: { _kind: 'updateEdges', edges: SEEDED } };
    page.update((p) => ({ ...p, status: 200, data: { ...(p.data as object), edgesForm: seeded } }));
    await settle();
  };

  it('the hidden field keeps the session\'s delta, not the seeded list', async () => {
    const mt = await mountPage('?tab=references');
    editButton(mt.target).click();
    await settle();
    await addRow(mt.target, A);
    await reload(mt);
    expect(JSON.parse(hidden(mt.target))).toEqual({ add: [{ targetId: 'a-pk', name: null }], remove: [] });
  });

  it('Save after the reload submits the delta, and the client check lets it through', async () => {
    const mt = await mountPage('?tab=references');
    editButton(mt.target).click();
    await settle();
    await addRow(mt.target, A);
    await reload(mt);
    const sent = await submitEnhanced(mt.target.querySelector<HTMLFormElement>('form[action="?/updateEdges"]')!, true);
    expect(sent.cancelled).toBe(false);
    expect(JSON.parse(String(sent.formData.get('edges')))).toEqual({ add: [{ targetId: 'a-pk', name: null }], remove: [] });
  });

  it('a change made after the reload is the delta too', async () => {
    const mt = await mountPage('?tab=references');
    editButton(mt.target).click();
    await settle();
    await reload(mt);
    await addRow(mt.target, A);
    expect(JSON.parse(hidden(mt.target))).toEqual({ add: [{ targetId: 'a-pk', name: null }], remove: [] });
  });

  it('control: with no reload the first save of a session still posts its delta', async () => {
    const mt = await mountPage('?tab=references');
    editButton(mt.target).click();
    await settle();
    await addRow(mt.target, A);
    const sent = await submitEnhanced(mt.target.querySelector<HTMLFormElement>('form[action="?/updateEdges"]')!, true);
    expect(sent.cancelled).toBe(false);
    expect(JSON.parse(String(sent.formData.get('edges')))).toEqual({ add: [{ targetId: 'a-pk', name: null }], remove: [] });
  });
});

// portal#2909: after a save whose outcome could not be confirmed, the person sees the edges the node holds now
// before they can save again; and after any failed save the editor reopens on those, not on the page's load.
describe('the editor after an unconfirmed save (portal#2909)', () => {
  const edgeFixture = (id: string, node: { id: string; loc: string; name: string }, name: string | null = null) =>
    ({ id, name, loc: `foo:${id}`, isRunnable: false, target: { ...node, memory: LIVE.memory } });
  const E_LIVE = WITH_EDGES.outgoingEdges[0];
  const HIDDEN = WITH_EDGES.outgoingEdges.slice(1);
  const unknown = () => failure('Something went wrong on our side.', { removed: [], added: [], incomplete: true });
  const fetchMock = () => globalThis.fetch as ReturnType<typeof vi.fn>;
  const edgeReads = () => fetchMock().mock.calls.filter((c) => String(c[0]).startsWith('/api/nodes/edges'));
  const answer = (edges: unknown[]) => new Response(JSON.stringify({ edges }), { status: 200 });
  // Answers are queued for the edge read alone; any other request gets the file's default, and an edge read nobody
  // queued an answer for fails.
  let edgeAnswers: Array<Response | Promise<Response>> = [];
  const queueEdgeRead = (edges: unknown[]) => edgeAnswers.push(answer(edges));
  const readFails = () => edgeAnswers.push(new Response('{"error":"x"}', { status: 502 }));
  beforeEach(() => {
    edgeAnswers = [];
    fetchMock().mockImplementation(async (url: string) =>
      String(url).startsWith('/api/nodes/edges') ? (edgeAnswers.shift() ?? new Response('{"error":"unexpected"}', { status: 500 })) : new Response('{}', { status: 200 }),
    );
  });
  const rows = (t: HTMLElement) => removeButtons(t).map((b) => b.parentElement!.textContent!.replace(/\s+/g, ' ').trim());
  const form = (t: HTMLElement) => t.querySelector<HTMLFormElement>('form[action="?/updateEdges"]')!;
  const click = async (b: HTMLElement) => {
    b.click();
    await settle();
  };
  const reload = async (t: HTMLElement, edges: unknown[]) => {
    queueEdgeRead(edges);
    await click(reloadButton(t)!);
  };
  /** Cancel while the node cannot be read, so what a failed save left in doubt stays in doubt. */
  const cancelUnread = async (t: HTMLElement) => {
    readFails();
    await click(byText(t, 'button', 'Cancel')!);
  };
  async function open() {
    const mt = await mountPage('?tab=references');
    await click(editButton(mt.target));
    return mt;
  }

  it.each([
    ['an incomplete report', unknown()],
    ['no report', failure('Something went wrong on our side.')],
  ])('after %s, Save is not offered and a submit is cancelled', async (_, result) => {
    const mt = await open();
    const { target } = mt;
    await addRow(target, A);
    await save(mt, result);
    expect(saveButton(target).disabled).toBe(true);
    expect(target.textContent).toMatch(/couldn.t confirm whether your changes were saved/i);
    expect(reloadButton(target)).toBeDefined();
    expect(await submitEnhanced(form(target))).toEqual({ cancelled: true });
  });

  // The POST got no answer at all: that is no more confirmed than an incomplete report.
  it('a save that got no answer keeps the editor and its rows, and asks for a reload', async () => {
    const mt = await open();
    const { target } = mt;
    await addRow(target, A);
    await submitEnhancedWithRawResult(form(target), { type: 'error', error: new Error('network'), status: 500 });
    await settle();
    expect(form(target)).not.toBeNull();
    expect(rows(target)).toHaveLength(2);
    expect(saveButton(target).disabled).toBe(true);
    expect(reloadButton(target)).toBeDefined();
  });

  // A's create took effect and never answered, and the read-back failed too.
  it('after a reload, removing the row of an unanswered create removes the edge', async () => {
    const mt = await open();
    const { target } = mt;
    await addRow(target, A);
    await save(mt, unknown());
    await reload(target, [E_LIVE, edgeFixture('e-A', A), ...HIDDEN]);
    expect(String(edgeReads()[0][0])).toBe('/api/nodes/edges?nodeId=leaf-pk');
    expect(rows(target)).toHaveLength(2);
    expect(saveButton(target).disabled).toBe(false);
    expect(reloadButton(target)).toBeUndefined();
    expect(payload(target)).toEqual({ add: [], remove: [] });
    await click(removeButtons(target)[1]);
    expect(payload(target)).toEqual({ add: [], remove: ['e-A'] });
  });

  it('after a reload, removing and re-adding an edge that still exists is not sent', async () => {
    const mt = await open();
    const { target } = mt;
    await addRow(target, A);
    await save(mt, unknown());
    await reload(target, [E_LIVE, ...HIDDEN]);
    await click(removeButtons(target)[0]);
    await addRow(target, { id: LIVE.id, loc: LIVE.loc, name: LIVE.name }, 'cites');
    expect(payload(target)).toEqual({ add: [{ targetId: 'a-pk', name: null }], remove: [] });
  });

  it('a reload keeps pending changes and what was typed', async () => {
    const mt = await open();
    const { target } = mt;
    await click(removeButtons(target)[0]);
    await addRow(target, A);
    const input = target.querySelector<HTMLInputElement>('#newEdgeTarget')!;
    input.value = 'half typed';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await save(mt, unknown());
    await reload(target, [E_LIVE, ...HIDDEN]);
    expect(payload(target)).toEqual({ add: [{ targetId: 'a-pk', name: null }], remove: ['e-live'] });
    expect(target.querySelector<HTMLInputElement>('#newEdgeTarget')!.value).toBe('half typed');
  });

  it('a reload says which edges left the list and which joined it', async () => {
    const mt = await open();
    const { target } = mt;
    await save(mt, unknown());
    await reload(target, [edgeFixture('e-C', C, 'uses'), ...HIDDEN]);
    expect(rows(target)).toHaveLength(1);
    expect(rows(target)[0]).toContain('uses');
    const note = target.querySelector('[data-testid="edges-reload-note"]')!.textContent!.replace(/\s+/g, ' ');
    expect(note).toMatch(/removed from the list, the node no longer has: Live One \(cites\)/i);
    expect(note).toMatch(/added to the list from the node: C \(uses\)/i);
  });

  // An incomplete report still carries what answered, so the row of a created edge has its id before any reload.
  it('an incomplete report gives a created edge its row at once, and removing that row removes the edge', async () => {
    const mt = await open();
    const { target } = mt;
    await addRow(target, A);
    await save(mt, failure('Something went wrong on our side.', { removed: [], added: [{ edgeId: 'e-A', targetId: 'a-pk', name: null }], incomplete: true }));
    expect(payload(target)).toEqual({ add: [], remove: [] });
    await click(removeButtons(target)[1]);
    expect(payload(target)).toEqual({ add: [], remove: ['e-A'] });
  });

  // The read the Cancel started is superseded by the Edit that follows, and must not clear that read's failure.
  it('a refresh after Cancel that answers late does not erase a newer read’s failure', async () => {
    const mt = await open();
    const { target } = mt;
    await save(mt, unknown());
    let release!: (r: Response) => void;
    edgeAnswers.push(new Promise<Response>((r) => (release = r)));
    await click(byText(target, 'button', 'Cancel')!);
    readFails();
    await click(editButton(target));
    expect(target.textContent).toMatch(/the editor didn.t open/);
    release(answer([E_LIVE]));
    await settle();
    expect(target.textContent).toMatch(/the editor didn.t open/);
  });

  it('a failed reload keeps the editor and its rows, says so, and still offers no Save', async () => {
    const mt = await open();
    const { target } = mt;
    await addRow(target, A);
    await save(mt, unknown());
    readFails();
    await click(reloadButton(target)!);
    expect(target.textContent).toMatch(/couldn.t reload the edges/i);
    expect(rows(target)).toHaveLength(2);
    expect(saveButton(target).disabled).toBe(true);
    await reload(target, [E_LIVE, ...HIDDEN]);
    expect(saveButton(target).disabled).toBe(false);
    expect(target.textContent).not.toMatch(/couldn.t reload the edges/i);
  });

  it('a reload that answers after Cancel does not reopen the editor', async () => {
    const mt = await open();
    const { target } = mt;
    await save(mt, unknown());
    let release!: (r: Response) => void;
    edgeAnswers.push(new Promise<Response>((r) => (release = r)));
    await click(reloadButton(target)!);
    expect(target.textContent).toContain('Reloading…');
    await cancelUnread(target);
    release(answer([edgeFixture('e-C', C)]));
    await settle();
    expect(target.querySelector('#newEdgeTarget')).toBeNull();
    expect(target.textContent).not.toContain('acme.com:mem-a:c');
  });

  // A page load in between means Cancel and Edit read nothing, so the first read is still the latest one.
  it('a reload that answers into a later editing session changes nothing there', async () => {
    const mt = await open();
    const { target, props } = mt;
    await save(mt, unknown());
    let release!: (r: Response) => void;
    edgeAnswers.push(new Promise<Response>((r) => (release = r)));
    await click(reloadButton(target)!);
    currentNode = { ...WITH_EDGES, revision: 5 } as never;
    props.data = await loadNode('leaf-pk');
    await settle();
    await click(byText(target, 'button', 'Cancel')!);
    await click(editButton(target));
    await click(removeButtons(target)[0]);
    release(answer([edgeFixture('e-C', C)]));
    await settle();
    expect(rows(target)).toEqual([]);
    expect(payload(target)).toEqual({ add: [], remove: ['e-live'] });
    expect(target.querySelector('[data-testid="edges-reload-note"]')).toBeNull();
  });

  it.each([
    ['an unknown outcome', unknown()],
    ['a reported failure', failure('1 of 2 changes saved. boom', { removed: [], added: [] })],
  ])('after %s, reopening the editor shows the edges the node holds now', async (_, result) => {
    const mt = await open();
    const { target } = mt;
    await save(mt, result);
    await cancelUnread(target);
    queueEdgeRead([edgeFixture('e-C', C), ...HIDDEN]);
    await click(editButton(target));
    expect(rows(target)).toEqual([expect.stringContaining('C')]);
    expect(target.textContent).not.toContain('Live One');
    expect(saveButton(target).disabled).toBe(false);
    await click(removeButtons(target)[0]);
    expect(payload(target)).toEqual({ add: [], remove: ['e-C'] });
  });

  it('after a failed save, Cancel refreshes the edges listed on the page', async () => {
    const mt = await open();
    const { target } = mt;
    await save(mt, unknown());
    queueEdgeRead([edgeFixture('e-C', C), ...HIDDEN]);
    await click(byText(target, 'button', 'Cancel')!);
    // The URN chip renders its parts apart; the loc tail is whole.
    expect(target.textContent).toContain('acme.com:mem-a:c');
    expect(target.textContent).not.toContain('Live One');
  });

  it('when the node cannot be read, the editor does not open on stale edges, and says why', async () => {
    const mt = await open();
    const { target } = mt;
    await save(mt, unknown());
    await cancelUnread(target);
    readFails();
    await click(editButton(target));
    expect(target.querySelector('#newEdgeTarget')).toBeNull();
    expect(target.textContent).toMatch(/couldn.t read this node.s current edges/i);
  });

  // Fresh page data supersedes what a failure left in doubt: no extra read.
  it('once the page has loaded the node again, the editor opens from the page data', async () => {
    const mt = await open();
    const { target, props } = mt;
    await save(mt, unknown());
    await cancelUnread(target);
    const before = edgeReads().length;
    currentNode = { ...WITH_EDGES, revision: 5, outgoingEdges: [edgeFixture('e-C', C)] } as never;
    props.data = await loadNode('leaf-pk');
    await settle();
    await click(editButton(target));
    expect(edgeReads()).toHaveLength(before);
    expect(rows(target)).toEqual([expect.stringContaining('C')]);
  });

  it('a page load that arrives later supersedes the edges read after a failure', async () => {
    const mt = await open();
    const { target, props } = mt;
    await save(mt, unknown());
    await reload(target, [edgeFixture('e-C', C), ...HIDDEN]);
    currentNode = { ...WITH_EDGES, revision: 5, outgoingEdges: [edgeFixture('e-B', B)] } as never;
    props.data = await loadNode('leaf-pk');
    await settle();
    await click(byText(target, 'button', 'Cancel')!);
    expect(target.textContent).toContain('acme.com:mem-a:b');
    expect(target.textContent).not.toContain('acme.com:mem-a:c');
  });

  it('when the page cannot refresh the edges after Cancel, it says they may be out of date', async () => {
    const mt = await open();
    const { target } = mt;
    await save(mt, unknown());
    expect(target.textContent).not.toMatch(/may be out of date/);
    await cancelUnread(target);
    expect(target.textContent).toMatch(/may be out of date/);
    expect(target.textContent).not.toMatch(/the editor didn.t open/);
    queueEdgeRead([E_LIVE]);
    await click(editButton(target));
    await click(byText(target, 'button', 'Cancel')!);
    expect(target.textContent).not.toMatch(/may be out of date/);
  });

  const goTo = async (props: Record<string, unknown>, nodeId: string) => {
    currentNode = { ...WITH_EDGES, id: nodeId, outgoingEdges: [edgeFixture('e-B', B)] } as never;
    setStubPage(`http://localhost/app/memories/mem-A/nodes/${nodeId}`, { id: 'mem-A', nodeId });
    props.data = await loadNode(nodeId);
    await settle();
  };

  it('a read still out when the person moves to another node changes nothing there', async () => {
    const mt = await open();
    const { target, props } = mt;
    await save(mt, unknown());
    await cancelUnread(target);
    let release!: (r: Response) => void;
    edgeAnswers.push(new Promise<Response>((r) => (release = r)));
    await click(editButton(target));
    expect(target.textContent).toContain('Loading…');
    await goTo(props, 'other-pk');
    release(answer([edgeFixture('e-C', C)]));
    await settle();
    expect(target.querySelector('#newEdgeTarget')).toBeNull();
    expect(target.textContent).not.toContain('acme.com:mem-a:c');
    expect(target.textContent).not.toContain('Loading…');
    // The answer for the node left behind is dropped, not reported as a failure on this one.
    expect(target.textContent).not.toMatch(/didn.t open|couldn.t (read|reload)/i);
  });

  it('a failed read’s message does not follow the person to another node', async () => {
    const mt = await open();
    const { target, props } = mt;
    await save(mt, unknown());
    await cancelUnread(target);
    readFails();
    await click(editButton(target));
    expect(target.textContent).toMatch(/the editor didn.t open/);
    await goTo(props, 'other-pk');
    expect(target.textContent).not.toMatch(/the editor didn.t open/);
  });

  it('a save that answers after the person moved to another node leaves that node’s editor alone', async () => {
    const mt = await open();
    const { target, props } = mt;
    await addRow(target, A);
    const pending = await submitEnhancedDeferred(form(target));
    await goTo(props, 'other-pk');
    await click(editButton(target));
    await pending.finish(unknown());
    await settle();
    expect(saveButton(target).disabled).toBe(false);
    expect(reloadButton(target)).toBeUndefined();
    expect(rows(target)).toHaveLength(1);
  });

  it('focus moves to Reload edges when Save is withdrawn, and on to the note once reloaded', async () => {
    const mt = await open();
    const { target } = mt;
    (document.activeElement as HTMLElement | null)?.blur();
    await save(mt, unknown());
    expect(document.activeElement).toBe(reloadButton(target));
    await reload(target, [E_LIVE]);
    expect(document.activeElement).toBe(target.querySelector('[data-testid="edges-reload-note"]'));
  });

  // portal#2919 local review F2: the page data for the same node was replaced while the read was out.
  it('a read that began before a newer page load of the same node is not installed, and Save stays withheld', async () => {
    const mt = await open();
    const { target, props } = mt;
    await save(mt, unknown());
    let release!: (r: Response) => void;
    edgeAnswers.push(new Promise<Response>((r) => (release = r)));
    await click(reloadButton(target)!);
    currentNode = { ...WITH_EDGES, revision: 5, outgoingEdges: [edgeFixture('e-B', B)] } as never;
    props.data = await loadNode('leaf-pk');
    await settle();
    release(answer([edgeFixture('e-C', C)]));
    await settle();
    expect(target.textContent).not.toContain('Added to the list from the node');
    expect(rows(target).join(' ')).not.toContain('C');
    expect(saveButton(target).disabled).toBe(true);
    expect(reloadButton(target)).toBeDefined();
    expect(target.textContent).toMatch(/couldn.t reload the edges/i);
  });

  it('an Edit that began before a newer page load opens on that page data', async () => {
    const mt = await open();
    const { target, props } = mt;
    await save(mt, unknown());
    await cancelUnread(target);
    let release!: (r: Response) => void;
    edgeAnswers.push(new Promise<Response>((r) => (release = r)));
    await click(editButton(target));
    currentNode = { ...WITH_EDGES, revision: 5, outgoingEdges: [edgeFixture('e-B', B)] } as never;
    props.data = await loadNode('leaf-pk');
    await settle();
    release(answer([edgeFixture('e-C', C)]));
    await settle();
    expect(rows(target)).toEqual([expect.stringContaining('B')]);
    expect(saveButton(target).disabled).toBe(false);
    expect(target.textContent).not.toContain('Loading…');
    expect(target.textContent).not.toMatch(/didn.t open|couldn.t (read|reload)/i);
  });

  // A page load of the same node leaves the edges marked stale for the OLD node object, so Cancel starts no read that
  // would supersede a reload still out.
  it('a reload sent before a page load, Cancel and reopen does not land in the reopened editor', async () => {
    const mt = await open();
    const { target, props } = mt;
    await save(mt, unknown());
    currentNode = { ...WITH_EDGES, revision: 5 } as never;
    props.data = await loadNode('leaf-pk');
    await settle();
    let release!: (r: Response) => void;
    edgeAnswers.push(new Promise<Response>((r) => (release = r)));
    await click(reloadButton(target)!);
    await click(byText(target, 'button', 'Cancel')!);
    await click(editButton(target));
    await addRow(target, A);
    release(answer([edgeFixture('e-C', C)]));
    await settle();
    expect(rows(target).join(' ')).not.toContain('C');
    expect(target.querySelector('[data-testid="edges-reload-note"]')).toBeNull();
    expect(payload(target)).toEqual({ add: [{ targetId: 'a-pk', name: null }], remove: [] });
  });

  // portal#2919 local review F1: a save sent from an editor the person has since cancelled and reopened.
  it.each([
    ['success', { type: 'success' as const, status: 200, data: { form: { id: 'edges', valid: true, posted: true, errors: {}, data: { _kind: 'updateEdges', edges: '{}' }, message: { type: 'success', text: 'Edges saved.' } } } }],
    ['failure', failure('1 of 2 changes saved. boom', { removed: [], added: [] })],
  ])('a %s from a save sent before Cancel does not close the reopened editor or lose its draft', async (_, late) => {
    const mt = await open();
    const { target } = mt;
    await addRow(target, A);
    const pending = await submitEnhancedDeferred(form(target));
    await click(byText(target, 'button', 'Cancel')!);
    await click(editButton(target));
    await addRow(target, B);
    await pending.finish(late);
    await settle();
    expect(target.querySelector('#newEdgeTarget')).not.toBeNull();
    expect(rows(target)).toHaveLength(2);
    expect(payload(target)).toEqual({ add: [{ targetId: 'b-pk', name: null }], remove: [] });
    // The reopened editor started from edges that save may have changed: it must be reloaded before it can save.
    expect(saveButton(target).disabled).toBe(true);
    expect(reloadButton(target)).toBeDefined();
  });

  // portal#2919 local delta F1: a second save from the reopened editor would share the first one's marker.
  it('a second save while an earlier one is unanswered is not sent, and the first answer then withdraws Save', async () => {
    const mt = await open();
    const { target } = mt;
    await addRow(target, A);
    const pending = await submitEnhancedDeferred(form(target));
    await click(byText(target, 'button', 'Cancel')!);
    await click(editButton(target));
    await addRow(target, B);
    expect(await submitEnhanced(form(target))).toEqual({ cancelled: true });
    await pending.finish({ type: 'success' as const, status: 200, data: { form: { id: 'edges', valid: true, posted: true, errors: {}, data: { _kind: 'updateEdges', edges: '{}' }, message: { type: 'success', text: 'Edges saved.' } } } });
    await settle();
    expect(target.querySelector('#newEdgeTarget')).not.toBeNull();
    expect(payload(target)).toEqual({ add: [{ targetId: 'b-pk', name: null }], remove: [] });
    expect(saveButton(target).disabled).toBe(true);
    // After the reload the reopened editor saves again.
    await reload(target, [E_LIVE, edgeFixture('e-A', A), ...HIDDEN]);
    expect(await submitEnhanced(form(target))).toEqual({ cancelled: false });
  });

  it('a late answer to a save sent before Cancel leaves the edges listed on the page marked as possibly out of date', async () => {
    const mt = await open();
    const { target } = mt;
    await addRow(target, A);
    const pending = await submitEnhancedDeferred(form(target));
    await click(byText(target, 'button', 'Cancel')!);
    await pending.finish(failure('boom', { removed: [], added: [] }));
    await settle();
    expect(target.textContent).toMatch(/may be out of date/);
  });

  it('opening and cancelling with no failed save reads nothing extra', async () => {
    const mt = await open();
    await click(byText(mt.target, 'button', 'Cancel')!);
    await click(editButton(mt.target));
    expect(edgeReads()).toHaveLength(0);
  });
});

// portal#2936: a successful save closes the editor and is followed by a reload of the page data. A reopen that lands
// before that reload would list the page's pre-save edges, and the baseline built from them would lack the saved edge
// (a later save would then offer it again, or not know it was there). The editor reads the node's edges first, as
// it does after a failed save, and opens on those.
describe('the editor reopened before the page data reloads after a successful save (portal#2936)', () => {
  const fetchMock = () => globalThis.fetch as ReturnType<typeof vi.fn>;
  const edgeReads = () => fetchMock().mock.calls.filter((c) => String(c[0]).startsWith('/api/nodes/edges'));
  const edgeFixture = (id: string, node: { id: string; loc: string; name: string }) =>
    ({ id, name: null, loc: `foo:${id}`, isRunnable: false, target: { ...node, memory: LIVE.memory } });
  const E_LIVE = WITH_EDGES.outgoingEdges[0];
  const HIDDEN = WITH_EDGES.outgoingEdges.slice(1);
  const E_A = edgeFixture('e-A', A);
  let edgeAnswers: Array<Response | Promise<Response>> = [];
  const queueEdgeRead = (edges: unknown[]) => edgeAnswers.push(new Response(JSON.stringify({ edges }), { status: 200 }));
  beforeEach(() => {
    edgeAnswers = [];
    fetchMock().mockImplementation(async (url: string) =>
      String(url).startsWith('/api/nodes/edges') ? (edgeAnswers.shift() ?? new Response('{"error":"unexpected"}', { status: 500 })) : new Response('{}', { status: 200 }),
    );
  });
  const success = { type: 'success' as const, status: 200, data: { form: { id: 'edges', valid: true, posted: true, errors: {}, data: { _kind: 'updateEdges', edges: '{"add":[],"remove":[]}' }, message: { type: 'success', text: 'Edges saved.' } } } };
  const rows = (t: HTMLElement) => removeButtons(t).map((b) => b.parentElement!.textContent!.replace(/\s+/g, ' ').trim());
  const click = async (b: HTMLElement) => {
    b.click();
    await settle();
  };
  /** Opens, adds A, saves with a success answer, and leaves the page data as it was (the reload is still out). */
  async function savedAddedA() {
    const mt = await mountPage('?tab=references');
    await click(editButton(mt.target));
    await addRow(mt.target, A);
    await submitEnhancedWithResult(mt.target.querySelector<HTMLFormElement>(FORM_ACTION)!, success);
    await settle();
    return mt;
  }

  it('lists the saved edge, and its baseline holds it', async () => {
    const mt = await savedAddedA();
    queueEdgeRead([E_LIVE, E_A, ...HIDDEN]);
    await click(editButton(mt.target));
    expect(rows(mt.target)).toEqual([expect.stringContaining('Live One'), expect.stringContaining('A')]);
    // Nothing was touched: an empty delta, so the saved edge is neither deleted nor created again.
    expect(JSON.parse(String(new FormData(mt.target.querySelector<HTMLFormElement>(FORM_ACTION)!).get('edges')))).toEqual({ add: [], remove: [] });
  });

  it('the page data that lands after the reopen changes neither the rows nor the baseline', async () => {
    const mt = await savedAddedA();
    queueEdgeRead([E_LIVE, E_A, ...HIDDEN]);
    await click(editButton(mt.target));
    currentNode = { ...WITH_EDGES, revision: 5, outgoingEdges: [E_LIVE, E_A, ...HIDDEN] } as never;
    mt.props.data = await loadNode('leaf-pk');
    await settle();
    expect(rows(mt.target)).toHaveLength(2);
    expect(payload(mt.target)).toEqual({ add: [], remove: [] });
    // A genuine removal still deletes the saved edge by its id.
    await click(removeButtons(mt.target)[1]);
    expect(payload(mt.target)).toEqual({ add: [], remove: ['e-A'] });
  });

  it('the first save from the reopened editor posts its delta', async () => {
    const mt = await savedAddedA();
    queueEdgeRead([E_LIVE, E_A, ...HIDDEN]);
    await click(editButton(mt.target));
    await addRow(mt.target, B);
    const sent = await submitEnhanced(mt.target.querySelector<HTMLFormElement>(FORM_ACTION)!, true);
    expect(sent.cancelled).toBe(false);
    expect(JSON.parse(String(sent.formData.get('edges')))).toEqual({ add: [{ targetId: 'b-pk', name: null }], remove: [] });
  });

  it('does not say the save failed', async () => {
    const mt = await savedAddedA();
    expect(mt.target.textContent).not.toMatch(/may be out of date/);
  });

  it('when the node cannot be read, the editor does not open on the pre-save list, and says why', async () => {
    const mt = await savedAddedA();
    edgeAnswers.push(new Response('{"error":"x"}', { status: 502 }));
    await click(editButton(mt.target));
    expect(mt.target.querySelector('#newEdgeTarget')).toBeNull();
    expect(mt.target.textContent).toMatch(/couldn.t read this node.s current edges/i);
  });

  // A reopen whose read is still out when the person goes A, B, A and opens A's editor there must not rebuild that
  // editor when the old answer lands: the pending addition would be dropped.
  it('a held reopen does not reset the editor opened after leaving and returning to the node', async () => {
    const mt = await savedAddedA();
    let release!: (r: Response) => void;
    edgeAnswers.push(new Promise<Response>((r) => (release = r)));
    await click(editButton(mt.target));
    const go = async (nodeId: string, edges: unknown[]) => {
      currentNode = { ...WITH_EDGES, id: nodeId, outgoingEdges: edges } as never;
      setStubPage(`http://localhost/app/memories/mem-A/nodes/${nodeId}`, { id: 'mem-A', nodeId });
      mt.props.data = await loadNode(nodeId);
      await settle();
    };
    await go('other-pk', [edgeFixture('e-B', B)]);
    await go('leaf-pk', [E_LIVE, E_A, ...HIDDEN]);
    queueEdgeRead([E_LIVE, E_A, ...HIDDEN]);
    await click(editButton(mt.target));
    await addRow(mt.target, B);
    expect(payload(mt.target)).toEqual({ add: [{ targetId: 'b-pk', name: null }], remove: [] });
    release(new Response(JSON.stringify({ edges: [E_LIVE, E_A, ...HIDDEN] }), { status: 200 }));
    await settle();
    expect(payload(mt.target)).toEqual({ add: [{ targetId: 'b-pk', name: null }], remove: [] });
    expect(mt.target.querySelector('#newEdgeTarget')).not.toBeNull();
  });

  // A page load that began before the save can publish after it, carrying the pre-save edges; a new object is no proof
  // the page holds the save, so the reopen still reads.
  it('a page load carrying the pre-save edges does not stand in for the read', async () => {
    const mt = await savedAddedA();
    currentNode = { ...WITH_EDGES, revision: 5 } as never;
    mt.props.data = await loadNode('leaf-pk');
    await settle();
    queueEdgeRead([E_LIVE, E_A, ...HIDDEN]);
    await click(editButton(mt.target));
    expect(edgeReads()).toHaveLength(1);
    expect(rows(mt.target)).toEqual([expect.stringContaining('Live One'), expect.stringContaining('A')]);
  });

  // A page load that began before the save can land after the successful read and replace the node with the
  // pre-save edges: the open editor is right, but closing and reopening it must not fall back to them.
  it('stale page data after a successful reopen does not stand in for the next reopen\'s read', async () => {
    const mt = await savedAddedA();
    queueEdgeRead([E_LIVE, E_A, ...HIDDEN]);
    await click(editButton(mt.target));
    // An unsaved edge and the removal of the saved one are pending when the old page list lands: both stay.
    await addRow(mt.target, B);
    await click(removeButtons(mt.target)[1]);
    currentNode = { ...WITH_EDGES, revision: 5 } as never;
    mt.props.data = await loadNode('leaf-pk');
    await settle();
    expect(payload(mt.target)).toEqual({ add: [{ targetId: 'b-pk', name: null }], remove: ['e-A'] });
    await click(byText(mt.target, 'button', 'Cancel')!);
    queueEdgeRead([E_LIVE, E_A, ...HIDDEN]);
    await click(editButton(mt.target));
    expect(edgeReads()).toHaveLength(2);
    expect(rows(mt.target)).toEqual([expect.stringContaining('Live One'), expect.stringContaining('A')]);
    expect(payload(mt.target)).toEqual({ add: [], remove: [] });
  });

  // One pending marker would be replaced by a save on another node.
  it('a save on another node does not end the requirement for this one', async () => {
    const mt = await savedAddedA();
    const go = async (nodeId: string, edges: unknown[]) => {
      currentNode = { ...WITH_EDGES, id: nodeId, outgoingEdges: edges } as never;
      setStubPage(`http://localhost/app/memories/mem-A/nodes/${nodeId}`, { id: 'mem-A', nodeId });
      mt.props.data = await loadNode(nodeId);
      await settle();
    };
    await go('other-pk', [edgeFixture('e-B', B)]);
    await click(editButton(mt.target));
    await submitEnhancedWithResult(mt.target.querySelector<HTMLFormElement>(FORM_ACTION)!, success);
    await settle();
    // Back on the first node, the page data is the pre-save list; the reopen still reads.
    await go('leaf-pk', [E_LIVE, ...HIDDEN]);
    queueEdgeRead([E_LIVE, E_A, ...HIDDEN]);
    queueEdgeRead([edgeFixture('e-B', B)]);
    await click(editButton(mt.target));
    expect(rows(mt.target)).toEqual([expect.stringContaining('Live One'), expect.stringContaining('A')]);
  });

  // A reload after a save is the normal timing: the click that was waiting for the read is not lost to it.
  it('a page load during the read does not lose the click: the read is asked again and the editor opens', async () => {
    const mt = await savedAddedA();
    let release!: (r: Response) => void;
    edgeAnswers.push(new Promise<Response>((r) => (release = r)));
    queueEdgeRead([E_LIVE, E_A, ...HIDDEN]);
    await click(editButton(mt.target));
    currentNode = { ...WITH_EDGES, revision: 5 } as never;
    mt.props.data = await loadNode('leaf-pk');
    await settle();
    release(new Response(JSON.stringify({ edges: [E_LIVE, E_A, ...HIDDEN] }), { status: 200 }));
    await settle();
    await settle();
    expect(edgeReads()).toHaveLength(2);
    expect(rows(mt.target)).toEqual([expect.stringContaining('Live One'), expect.stringContaining('A')]);
    expect(mt.target.textContent).not.toMatch(/couldn.t read this node.s current edges/i);
  });

  // The retries are bounded: a page that keeps reloading ends closed after three reads. No request failed, so no failure
  // is claimed (portal#2952, the gate's decision); the next click reads again.
  it('a page that reloads on every attempt ends closed, without a failure message, after three reads', async () => {
    const mt = await savedAddedA();
    const held3 = [0, 1, 2].map(() => {
      let release!: (r: Response) => void;
      const p = new Promise<Response>((r) => (release = r));
      edgeAnswers.push(p);
      return release;
    });
    const click1 = click(editButton(mt.target));
    for (let i = 0; i < 3; i++) {
      currentNode = { ...WITH_EDGES, revision: 6 + i } as never;
      mt.props.data = await loadNode('leaf-pk');
      await settle();
      held3[i](new Response(JSON.stringify({ edges: [E_LIVE, E_A, ...HIDDEN] }), { status: 200 }));
      await settle();
    }
    await click1;
    expect(edgeReads()).toHaveLength(3);
    expect(mt.target.querySelector('#newEdgeTarget')).toBeNull();
    expect(mt.target.textContent).not.toMatch(/couldn.t read this node.s current edges/i);
    expect(mt.target.textContent).not.toContain('Loading…');
  });

  type Mt = Awaited<ReturnType<typeof savedAddedA>>;
  const go = async (mt: Mt, nodeId: string, edges: unknown[]) => {
    currentNode = { ...WITH_EDGES, id: nodeId, outgoingEdges: edges } as never;
    setStubPage(`http://localhost/app/memories/mem-A/nodes/${nodeId}`, { id: 'mem-A', nodeId });
    mt.props.data = await loadNode(nodeId);
    await settle();
  };

  // portal#2952 item 1: a save answered after the person left its node still has to mark that node, or coming back to
  // it opens the editor on page data that may predate the save, and the next save deletes what it does not list
  // (hrn:node:hadronmemory.com:specs:cor:api:210:02).
  describe('a save answered after the person left the node (portal#2952)', () => {
    /** Opens the node's editor, adds A, sends the save, and leaves it unanswered. */
    async function sentOnLeaf() {
      const mt = await mountPage('?tab=references');
      await click(editButton(mt.target));
      await addRow(mt.target, A);
      const pending = await submitEnhancedDeferred(mt.target.querySelector<HTMLFormElement>(FORM_ACTION)!);
      return { mt, pending };
    }
    const lateFailures = [
      ['an incomplete report', failure('Something went wrong on our side.', { removed: [], added: [], incomplete: true })],
      ['no report', failure('Something went wrong on our side.')],
      ['a complete report', failure('boom', { removed: [], added: [{ edgeId: 'e-A', targetId: 'a-pk', name: null }] })],
    ] as const;

    it('a late success marks the node: back on it, the editor reads first and opens on that answer', async () => {
      const { mt, pending } = await sentOnLeaf();
      await go(mt, 'other-pk', [edgeFixture('e-B', B)]);
      await pending.finish(success);
      await settle();
      await go(mt, 'leaf-pk', [E_LIVE, ...HIDDEN]);
      queueEdgeRead([E_LIVE, E_A, ...HIDDEN]);
      await click(editButton(mt.target));
      expect(edgeReads()).toHaveLength(1);
      expect(rows(mt.target)).toEqual([expect.stringContaining('Live One'), expect.stringContaining('A')]);
    });

    it.each(lateFailures)('a late failure with %s marks it too: the save may have been applied', async (_, result) => {
      const { mt, pending } = await sentOnLeaf();
      await go(mt, 'other-pk', [edgeFixture('e-B', B)]);
      await pending.finish(result);
      await settle();
      await go(mt, 'leaf-pk', [E_LIVE, ...HIDDEN]);
      queueEdgeRead([E_LIVE, E_A, ...HIDDEN]);
      await click(editButton(mt.target));
      expect(edgeReads()).toHaveLength(1);
      expect(rows(mt.target)).toEqual([expect.stringContaining('Live One'), expect.stringContaining('A')]);
    });

    it('the node the person is on is left alone: its editor, its notes and its own requirement', async () => {
      const { mt, pending } = await sentOnLeaf();
      await go(mt, 'other-pk', [edgeFixture('e-B', B)]);
      await click(editButton(mt.target));
      await pending.finish(success);
      await settle();
      expect(saveButton(mt.target).disabled).toBe(false);
      expect(reloadButton(mt.target)).toBeUndefined();
      expect(mt.target.textContent).not.toMatch(/couldn.t confirm|may be out of date/i);
      expect(rows(mt.target)).toEqual([expect.stringContaining('B')]);
      // It was never saved: closing and opening it again reads nothing.
      await click(byText(mt.target, 'button', 'Cancel')!);
      await click(editButton(mt.target));
      expect(edgeReads()).toHaveLength(0);
    });

    it('a validation failure sent nothing, so it marks nothing', async () => {
      const { mt, pending } = await sentOnLeaf();
      await go(mt, 'other-pk', [edgeFixture('e-B', B)]);
      await pending.finish({ type: 'failure', status: 400, data: { form: { id: 'edges', valid: false, posted: true, errors: { edges: ['bad'] }, data: { _kind: 'updateEdges', edges: '{}' } } } });
      await settle();
      await go(mt, 'leaf-pk', [E_LIVE, ...HIDDEN]);
      await click(editButton(mt.target));
      expect(edgeReads()).toHaveLength(0);
      expect(rows(mt.target)).toEqual([expect.stringContaining('Live One')]);
    });

    // portal#2969 blind review F2: only a result that says the form was invalid proves nothing was written.
    it('a late 400 that does not say the form was invalid may have been applied, so it marks the node', async () => {
      const { mt, pending } = await sentOnLeaf();
      await go(mt, 'other-pk', [edgeFixture('e-B', B)]);
      await pending.finish({ type: 'failure', status: 400, data: { form: { id: 'edges', valid: true, posted: true, errors: {}, data: { _kind: 'updateEdges', edges: '{}' } } } });
      await settle();
      await go(mt, 'leaf-pk', [E_LIVE, ...HIDDEN]);
      queueEdgeRead([E_LIVE, E_A, ...HIDDEN]);
      await click(editButton(mt.target));
      expect(edgeReads()).toHaveLength(1);
    });

    it('a save from an editor that was cancelled marks its node, so a later page load does not stand in for a read', async () => {
      const { mt, pending } = await sentOnLeaf();
      await click(byText(mt.target, 'button', 'Cancel')!);
      await pending.finish(success);
      await settle();
      queueEdgeRead([E_LIVE, E_A, ...HIDDEN]);
      await click(editButton(mt.target));
      await click(byText(mt.target, 'button', 'Cancel')!);
      // A page load that began before the save lands with the pre-save edges.
      currentNode = { ...WITH_EDGES, revision: 5 } as never;
      mt.props.data = await loadNode('leaf-pk');
      await settle();
      queueEdgeRead([E_LIVE, E_A, ...HIDDEN]);
      await click(editButton(mt.target));
      expect(edgeReads()).toHaveLength(2);
      expect(rows(mt.target)).toEqual([expect.stringContaining('Live One'), expect.stringContaining('A')]);
    });

    it('control: a node that was never saved opens from its page data, with no read', async () => {
      const mt = await mountPage('?tab=references');
      await go(mt, 'other-pk', [edgeFixture('e-B', B)]);
      await go(mt, 'leaf-pk', [E_LIVE, ...HIDDEN]);
      await click(editButton(mt.target));
      expect(edgeReads()).toHaveLength(0);
      expect(rows(mt.target)).toEqual([expect.stringContaining('Live One')]);
    });

    it('control: a success answered on the node itself leaves one marker, and one read on reopen', async () => {
      const mt = await savedAddedA();
      queueEdgeRead([E_LIVE, E_A, ...HIDDEN]);
      await click(editButton(mt.target));
      expect(edgeReads()).toHaveLength(1);
    });
  });

  // portal#2952 item 2: a read that failed and a read that was replaced are different outcomes. Only a replacement
  // by a page load is asked again.
  describe('a failed edge read is not a replaced one (portal#2952)', () => {
    it('a failure that coincides with a page load is reported once, not asked again', async () => {
      const mt = await savedAddedA();
      let release!: (r: Response) => void;
      edgeAnswers.push(new Promise<Response>((r) => (release = r)));
      await click(editButton(mt.target));
      currentNode = { ...WITH_EDGES, revision: 5 } as never;
      mt.props.data = await loadNode('leaf-pk');
      await settle();
      release(new Response('{"error":"x"}', { status: 502 }));
      await settle();
      await settle();
      expect(edgeReads()).toHaveLength(1);
      expect(mt.target.textContent).toMatch(/couldn.t read this node.s current edges/i);
      expect(mt.target.querySelector('#newEdgeTarget')).toBeNull();
    });

    // portal#2969 blind review F1: the Reload was sent from an editor that has since been closed.
    it('a replaced Reload does not put its failure on the page once its editor is closed', async () => {
      const mt = await mountPage('?tab=references');
      await click(editButton(mt.target));
      await addRow(mt.target, A);
      await save(mt, failure('Something went wrong on our side.', { removed: [], added: [], incomplete: true }));
      let release!: (r: Response) => void;
      edgeAnswers.push(new Promise<Response>((r) => (release = r)));
      await click(reloadButton(mt.target)!);
      currentNode = { ...WITH_EDGES, revision: 5 } as never;
      mt.props.data = await loadNode('leaf-pk');
      await settle();
      await click(byText(mt.target, 'button', 'Cancel')!);
      release(new Response(JSON.stringify({ edges: [E_LIVE, ...HIDDEN] }), { status: 200 }));
      await settle();
      expect(mt.target.textContent).not.toMatch(/the editor didn.t open/i);
    });

    it('a failure alone is one request, the message, and a closed editor', async () => {
      const mt = await savedAddedA();
      edgeAnswers.push(new Response('{"error":"x"}', { status: 502 }));
      await click(editButton(mt.target));
      expect(edgeReads()).toHaveLength(1);
      expect(mt.target.textContent).toMatch(/couldn.t read this node.s current edges/i);
      expect(mt.target.querySelector('#newEdgeTarget')).toBeNull();
    });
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
