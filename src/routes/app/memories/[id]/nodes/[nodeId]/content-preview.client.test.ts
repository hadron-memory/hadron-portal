/**
 * #2689 — Content tab: Preview renders the UNSAVED draft in place of the Source
 * textarea, writes no revision, and keeps the draft.
 *
 * Mounts the REAL node page with data from the REAL loader, as save-focus does.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { resetStubPage, setStubPage } from '$lib/test/stubs/app-stores';
import { NODE_BY_ID_QUERY, NODE_QUERY, NODE_REVISIONS_PAGE_QUERY } from '$lib/server/queries';
import { createNodeStrings } from '$lib/i18n/create-node-strings';
import Page from './+page.svelte';
import { load } from './+page.server';

const renderFails = vi.hoisted(() => ({ on: false }));
vi.mock('$lib/markdown/node-renderer', async (orig) => {
  const actual = await orig<typeof import('$lib/markdown/node-renderer')>();
  return {
    ...actual,
    renderNodeMarkdown: (...args: Parameters<typeof actual.renderNodeMarkdown>) => {
      if (renderFails.on) throw new Error('render failed');
      return actual.renderNodeMarkdown(...args);
    },
  };
});
const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));
vi.mock('$lib/server/guards', () => ({ requireNonConsumer: vi.fn().mockResolvedValue(undefined) }));

const NODE_BASE = {
  id: 'leaf-pk', memoryId: 'mem-A', loc: 'foo', name: 'Foo', revision: 4,
  nodeType: 'info', alias: null, description: null, content: 'saved body', abstract: 'sum',
  tokens: null, tags: [], seq: null, data: null, properties: null,
  objectType: null, ownerRepo: null,
  isRunnable: false, createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-10-01T00:00:00Z',
  outgoingEdges: [], incomingEdges: [],
};
const PARENT = {
  canWriteMemory: true,
  graph: { id: 'mem-A', urn: 'hrn:mem:acme.com:mem-a', name: 'Mem A', class: 'org', isEncrypted: false, schema: null },
  graphNodes: [{ id: 'leaf-pk', memoryId: 'mem-A', loc: 'foo', name: 'Foo', nodeType: 'info', tags: [] }],
  isConsumerMode: false,
  activeOrgId: 'org-1',
  user: { id: 'u1' },
};

const mounted: Array<Mounted<Record<string, unknown>>> = [];
beforeEach(() => {
  mockRequest.mockReset();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => {
  renderFails.on = false;
  while (mounted.length) mounted.pop()!.unmount();
  vi.unstubAllGlobals();
  resetStubPage();
  document.body.innerHTML = '';
});

async function mountPage(content: string, canWriteMemory = true) {
  const NODE = { ...NODE_BASE, content };
  const href = 'http://localhost/app/memories/mem-A/nodes/leaf-pk?tab=content';
  setStubPage(href, { id: 'mem-A', nodeId: 'leaf-pk' });
  mockRequest.mockImplementation(async (doc: string) => {
    if (doc === NODE_BY_ID_QUERY || doc === NODE_QUERY) return { node: NODE };
    if (doc === NODE_REVISIONS_PAGE_QUERY) return { nodeRevisionsPage: { items: [], total: 0, hasMore: false } };
    return { memories: { items: [], total: 0 }, node: null, nodeRevisions: [] };
  });
  const data = (await load({
    params: { id: 'mem-A', nodeId: 'leaf-pk' },
    locals: { token: 'tok' },
    url: new URL(href),
    parent: vi.fn().mockResolvedValue({ ...PARENT, canWriteMemory }),
  } as never)) as Record<string, unknown>;
  const props = reactiveProps<Record<string, unknown>>({ data: { ...PARENT, canWriteMemory, ...data }, form: null });
  const m = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  if (!m.target.isConnected) document.body.appendChild(m.target);
  for (let i = 0; i < 20; i++) await tick(); // marked is a dynamic import
  flushSync();
  return m;
}

const buttonNamed = (t: HTMLElement, label: string) =>
  Array.from(t.querySelectorAll('button')).find((b) => b.textContent?.trim() === label);
// The page carries other textareas (composers); the Source editor is the one with its own placeholder.
const editor = (t: HTMLElement) =>
  Array.from(t.querySelectorAll<HTMLTextAreaElement>('textarea')).find((a) => a.placeholder === createNodeStrings.contentSourcePlaceholder()) ?? null;
// Save and Preview share one row; find it from the toggle so it works with the textarea gone.
const toggle = (t: HTMLElement) => buttonNamed(t, 'Preview') ?? buttonNamed(t, 'Back to source');
const inEditorRow = (t: HTMLElement, label: string) =>
  Array.from(toggle(t)?.parentElement?.querySelectorAll('button') ?? []).find((b) => b.textContent?.trim() === label);
const preview = (t: HTMLElement) => t.querySelector('[data-testid="content-preview"]');
async function openSourceWith(t: HTMLElement, draft: string) {
  buttonNamed(t, 'Source')!.click();
  flushSync();
  const area = editor(t)!;
  area.value = draft;
  area.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
  return area;
}
async function settle() {
  for (let i = 0; i < 5; i++) await tick();
  flushSync();
}

const DRAFT = ['# Title', '', 'See [[nowhere]] here.', '', '| a | b |', '| - | - |', '| 1 | 2 |', '', '<script>window.__pwned = 1</script>', '<p>kept</p>'].join('\n');

describe('Content tab Preview (#2689)', () => {
  it('is offered in the Source toolbar and replaces the textarea with the rendered draft', async () => {
    const { target } = await mountPage('saved body');
    expect(buttonNamed(target, 'Preview')).toBeUndefined(); // not while viewing Rendered
    await openSourceWith(target, DRAFT);
    buttonNamed(target, 'Preview')!.click();
    await settle();
    const pane = preview(target)!;
    expect(pane).not.toBeNull();
    expect(editor(target)).toBeNull();
    expect(pane.querySelector('h1')?.textContent).toBe('Title');
    expect(pane.querySelector('table')).not.toBeNull();
    expect(pane.innerHTML).not.toContain('<script');
    expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined();
    expect(pane.innerHTML).toContain('<p>kept</p>');
    expect(buttonNamed(target, 'Back to source')).toBeDefined();
  });

  it('the preview pane is height-bound and scrolls internally, so Save stays in view (blind F-P2)', async () => {
    const { target } = await mountPage('saved body');
    await openSourceWith(target, DRAFT);
    buttonNamed(target, 'Preview')!.click();
    await settle();
    const pane = preview(target)!;
    expect((pane as HTMLElement).style.height).toMatch(/^\d+px$/); // measured by fillViewport, like the textarea
    expect(pane.className).toContain('overflow-y-auto');
  });

  it('a read-only viewer is not offered Preview (QA F1)', async () => {
    const { target } = await mountPage('saved body', false);
    buttonNamed(target, 'Source')!.click();
    flushSync();
    expect(editor(target)).not.toBeNull();
    expect(toggle(target)).toBeUndefined();
  });

  it('shows what Rendered shows for the same text (one render path)', async () => {
    // The node is saved with DRAFT, so its wikilink map already covers the draft's wikilink.
    const { target } = await mountPage(DRAFT);
    const rendered = target.querySelector('.prose')!.innerHTML;
    expect(rendered).toContain('<table');
    expect(rendered).toContain('wikilink');
    await openSourceWith(target, DRAFT);
    buttonNamed(target, 'Preview')!.click();
    await settle();
    expect(preview(target)!.querySelector('.prose')!.innerHTML).toBe(rendered);
  });

  it('a wikilink typed into the draft stays unresolved until the node is saved (the map is the saved one)', async () => {
    const { target } = await mountPage('saved body');
    await openSourceWith(target, 'See [[brand-new]].');
    buttonNamed(target, 'Preview')!.click();
    await settle();
    const pane = preview(target)!;
    expect(pane.querySelector('a.wikilink')).toBeNull();
    expect(pane.textContent).toContain('brand-new');
  });

  it('sends no save request, keeps the dirty draft through Back to source, and Save then saves it', async () => {
    const { target } = await mountPage('saved body');
    const fetchMock = vi.fn().mockResolvedValue({ text: async () => JSON.stringify({ type: 'success', status: 200, data: '[]' }) });
    vi.stubGlobal('fetch', fetchMock);
    const area = await openSourceWith(target, 'edited draft');
    const requestsBefore = mockRequest.mock.calls.length;

    buttonNamed(target, 'Preview')!.click();
    await settle();
    buttonNamed(target, 'Back to source')!.click();
    await settle();

    expect(fetchMock).not.toHaveBeenCalled(); // the content save is a POST to ?/updateContent
    expect(mockRequest.mock.calls.length).toBe(requestsBefore);
    const back = editor(target)!;
    expect(back.value).toBe('edited draft');
    expect(back.isConnected).toBe(true);
    expect(inEditorRow(target, 'Save')!.disabled).toBe(false); // still dirty

    buttonNamed(target, 'Preview')!.click();
    await settle();
    inEditorRow(target, 'Save')!.click(); // reachable from the preview
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain('?/updateContent');
  });

  it('an empty draft shows the empty state, not a blank pane', async () => {
    const { target } = await mountPage('saved body');
    await openSourceWith(target, '   ');
    buttonNamed(target, 'Preview')!.click();
    await settle();
    const pane = preview(target)!;
    expect(pane.textContent?.trim().length).toBeGreaterThan(0);
    expect(pane.querySelector('.prose')).toBeNull();
    expect(pane.querySelector('[role="alert"]')).toBeNull();
  });

  it('a render failure shows an inline error and keeps the draft', async () => {
    const { target } = await mountPage('saved body');
    const warn = vi.spyOn(console, 'warn');
    await openSourceWith(target, 'will not render');
    renderFails.on = true;
    buttonNamed(target, 'Preview')!.click();
    await settle();
    const alert = preview(target)?.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain("Couldn't render this preview");
    expect(warn.mock.calls.some((c) => String(c[0]).includes('preview'))).toBe(true); // not a silent catch (#2729)
    buttonNamed(target, 'Back to source')!.click();
    await settle();
    expect(editor(target)!.value).toBe('will not render');
  });

  it('focus lands on the textarea after Back to source, and the button is a plain tab stop', async () => {
    const { target } = await mountPage('saved body');
    await openSourceWith(target, 'x');
    const toggle = buttonNamed(target, 'Preview')!;
    expect(toggle.type).toBe('button');
    expect(toggle.tabIndex).toBe(0);
    toggle.click();
    await settle();
    buttonNamed(target, 'Back to source')!.focus();
    buttonNamed(target, 'Back to source')!.click();
    await settle();
    expect(document.activeElement).toBe(editor(target));
  });

  it('leaving Source drops the preview', async () => {
    const { target } = await mountPage('saved body');
    await openSourceWith(target, 'x');
    buttonNamed(target, 'Preview')!.click();
    await settle();
    expect(preview(target)).not.toBeNull();
    buttonNamed(target, 'Rendered')!.click();
    await settle();
    buttonNamed(target, 'Source')!.click();
    await settle();
    expect(preview(target)).toBeNull();
    expect(editor(target)).not.toBeNull();
  });

  describe('follow-ups (#2729)', () => {
    async function previewOf(draft: string) {
      const m = await mountPage('saved body');
      await openSourceWith(m.target, draft);
      buttonNamed(m.target, 'Preview')!.click();
      await settle();
      return m;
    }

    it('says on screen that the preview is the unsaved draft, never that it is saved', async () => {
      const { target } = await previewOf('x');
      const note = target.querySelector('[data-testid="content-preview-note"]')!;
      expect(note.textContent).toBe('Preview of your draft, not saved');
      expect(target.querySelector('[data-testid="content-preview-note"]')).not.toBeNull();
      await openSourceWith(target, 'x'); // no-op when already in preview; the note is preview-only
      buttonNamed(target, 'Back to source')!.click();
      await settle();
      expect(target.querySelector('[data-testid="content-preview-note"]')).toBeNull();
    });

    it('the toggle controls a region that exists, in both states, and the swap is announced', async () => {
      const { target } = await mountPage('saved body');
      await openSourceWith(target, 'x');
      const btn = toggle(target)!;
      const id = btn.getAttribute('aria-controls');
      expect(id).toBeTruthy();
      expect(target.querySelector(`#${id}`)).not.toBeNull(); // source state
      btn.click();
      await settle();
      expect(toggle(target)!.getAttribute('aria-controls')).toBe(id);
      expect(target.querySelector(`#${id}`)).not.toBeNull(); // preview state
      expect(target.querySelector('[data-testid="content-preview-note"]')!.getAttribute('role')).toBe('status');
    });

    it('the toggle has a 44px target on a coarse pointer', async () => {
      const { target } = await mountPage('saved body');
      await openSourceWith(target, 'x');
      expect(toggle(target)!.className).toContain('pointer-coarse:min-h-11');
    });

    it('drops the preview when the node turns write-locked mid-preview', async () => {
      const m = await previewOf('x');
      const props = m.props as unknown as { data: Record<string, unknown> };
      props.data = { ...props.data, canWriteMemory: false };
      await settle();
      expect(toggle(m.target)).toBeUndefined();
      expect(preview(m.target)).toBeNull();
      expect(editor(m.target)).not.toBeNull();
    });

    it('drops the preview when the page moves to another node', async () => {
      const m = await previewOf('x');
      const props = m.props as unknown as { data: Record<string, unknown> };
      const d = props.data as { node: Record<string, unknown> };
      props.data = { ...props.data, node: { ...d.node, id: 'other-pk', loc: 'bar' } };
      await settle();
      expect(preview(m.target)).toBeNull();
    });

    it('previews a frontmatter draft through the panel as its own block', async () => {
      const { target } = await previewOf('---\ntitle: A\n---\n# Body');
      const pane = preview(target)!;
      expect(pane.querySelector('pre')?.textContent).toBe('---\ntitle: A\n---');
      expect(pane.querySelector('h1')?.textContent).toBe('Body');
    });
  });
});
