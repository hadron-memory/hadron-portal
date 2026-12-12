/**
 * portal#3152: a refused Approve on the Agent's Boot prompt tab stays on screen through the page reload that follows it.
 *
 * The reload delivers a fresh `data.bootApproveForm` through the PAGE STORE, which superForm rebinds from and so clears
 * its message; when the source revision moved too, the keyed tab is also remounted. A test that stubs `invalidateAll`
 * and updates only the `data` prop passes on the broken page, so `reload()` here pushes both
 * (hrn:node:hadronmemory.com:hadron-portal:findings:invalidateall-drops-failed-action-form).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { captureUnhandledRejections, mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { page, setStubPage, resetStubPage } from '$lib/test/stubs/app-stores';
import { beginEnhanced, submitEnhanced, submitEnhancedWithResult, resetKitAppliedResults } from '$lib/test/stubs/app-forms';
import { navigationCalls, navigationHooks, resetNavigationCalls } from '$lib/test/stubs/app-navigation';
import type { BootSourceView, CompiledView } from '$lib/server/boot-source';
import Page from './+page.svelte';
import { pageData } from './page-fixture';

const MISMATCH = 'Someone updated the prompt after you opened it, so nothing was approved.';
const DENIED = 'You can’t approve this boot prompt.';
const GONE = 'This node no longer exists, or you no longer have access to it.';

const compiled = (revision: number, over: Partial<CompiledView> = {}): CompiledView => ({
  id: 'c1', urn: 'hrn:node:ada:sys:boot:compiled', memoryId: 'mem-sys', revision, content: `compiled ${revision}`, approvedRevision: 1, pending: true, lint: null, ...over,
});
const view = (c: CompiledView, sourceRevision = 3): BootSourceView => ({
  mode: 'source',
  node: { id: 'n1', urn: 'hrn:node:ada:sys:boot:source', memoryId: 'mem-sys', revision: sourceRevision, content: '# Boot\n', approval: { state: 'NOT_APPROVED', tone: 'neutral', approval: null, canApprove: true } },
  compiled: c,
});

let mounted: Mounted<Record<string, unknown>> | null = null;
afterEach(() => { mounted?.unmount(); mounted = null; resetNavigationCalls(); resetStubPage(); resetKitAppliedResults(); });

async function settle() { for (let i = 0; i < 8; i++) await tick(); flushSync(); }

async function open(first: BootSourceView = view(compiled(5))) {
  setStubPage('http://localhost/app/agents/a', { id: 'a' });
  const load = async (agentId: string, next: BootSourceView, canManageAgent: boolean | null) => ({
    ...(await pageData(agentId, { mentionOnly: false })), canManageAgent, bootSource: next,
  });
  const data = await load('a', first, true);
  page.update((p) => ({ ...p, data }));
  const props = reactiveProps<Record<string, unknown>>({ data, form: null });
  mounted = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  await settle();
  const root = mounted.target;
  [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Boot prompt')!.click();
  await settle();
  /** What `invalidateAll()` does: a fresh load reaches the page through BOTH the page store and the `data` prop, with no `form`. */
  const reload = async (next: BootSourceView, { agentId = 'a', canManage = true as boolean | null } = {}) => {
    const fresh = await load(agentId, next, canManage);
    page.update((p) => ({ ...p, params: { id: agentId }, form: null, data: fresh }));
    props.data = fresh; props.form = null;
    await settle();
  };
  return { root, props, reload };
}

const approveForm = (root: HTMLElement) => root.querySelector<HTMLFormElement>('form[action="?/approveBootPrompt"]');
const step = (root: HTMLElement) => root.querySelector<HTMLElement>('[data-boot-step="approve"]');
const hidden = (root: HTMLElement, name: string) => root.querySelector<HTMLInputElement>(`[data-boot-approve] input[name=${name}]`)?.value;
const alerts = (root: HTMLElement, text: string) => [...root.querySelectorAll('[role=alert]')].filter((a) => (a.textContent ?? '').includes(text));
const result = (status: number, text: string, type: 'error' | 'success' = 'error') => ({
  type: (type === 'success' ? 'success' : 'failure') as 'success' | 'failure', status,
  data: { form: { id: 'bootApprove:a', valid: true, posted: true, errors: {}, data: { _kind: 'bootApprove', nodeId: 'c1', revision: 5 }, message: { type, text } } },
});
/** Press Approve and deliver `answer`: kit hands it to the page as its `form` prop as well. */
async function press(root: HTMLElement, props: Record<string, unknown>, answer: ReturnType<typeof result>) {
  await submitEnhancedWithResult(approveForm(root)!, answer, { update: async () => {} });
  props.form = answer.data;
  await settle();
}

describe('portal#3152: the refusal outlasts the reload', () => {
  it.each([
    ['only the compiled revision moved', 3],
    ['the source revision moved too', 4],
  ])('409, %s: still in step 4, once, in the alert region that already held it', async (_n, sourceRevision) => {
    const { root, props, reload } = await open();
    await press(root, props, result(409, MISMATCH));
    const region = alerts(step(root)!, MISMATCH)[0];
    expect(region).toBeDefined();
    await reload(view(compiled(6), sourceRevision));
    expect(alerts(root, MISMATCH)).toEqual([region]);
    expect(step(root)!.contains(region)).toBe(true);
    // Nothing claims success, and the button names the revision now on screen, unsent.
    expect(step(root)!.textContent).toContain('Revision 6 is ready but not approved');
    expect(step(root)!.textContent).not.toContain('Revision 5 approved');
    expect(hidden(root, 'revision')).toBe('6');
    // A later Refresh does not erase it either.
    await reload(view(compiled(7), sourceRevision));
    expect(alerts(root, MISMATCH)).toHaveLength(1);
  });

  it('a new source revision still re-reads the source lint', async () => {
    const urls: string[] = [];
    const { vi } = await import('vitest');
    vi.stubGlobal('fetch', vi.fn(async (url: string) => { urls.push(String(url)); return { ok: true, json: async () => ({ id: 'n1', revision: 3, page: { items: [], total: 0, nextCursor: null } }) }; }));
    try {
      const { reload } = await open();
      const lintReads = () => urls.filter((u) => u.includes('/boot-source/lint')).length;
      const before = lintReads();
      expect(before).toBeGreaterThan(0);
      await reload(view(compiled(5), 4));
      expect(lintReads()).toBe(before + 1);
    } finally { vi.unstubAllGlobals(); }
  });

  it.each([
    ['compiled-only', { mode: 'compiled-only', compiled: compiled(6) } as unknown as BootSourceView],
    ['source-unreadable', { mode: 'source-unreadable' } as unknown as BootSourceView],
    ['unknown', { mode: 'unknown' } as unknown as BootSourceView],
  ])('409, then the reload leaves source mode (%s): still shown, once', async (_n, next) => {
    const { root, props, reload } = await open();
    await press(root, props, result(409, MISMATCH));
    await reload(next);
    expect(step(root)).toBeNull();
    expect(alerts(root, MISMATCH)).toHaveLength(1);
    expect(approveForm(root)).toBeNull();
  });

  it.each([[403, DENIED], [404, GONE]])('a %s refusal is kept through a later reload, and no Approve is offered to someone who can no longer manage', async (status, text) => {
    const { root, props, reload } = await open();
    await press(root, props, result(status, text));
    await reload(view(compiled(5)), { canManage: false });
    expect(alerts(root, text)).toHaveLength(1);
    expect(approveForm(root)).toBeNull();
  });

  it('is cleared when the next press starts, and a success then shows only the success', async () => {
    const { root, props, reload } = await open();
    await press(root, props, result(409, MISMATCH));
    await reload(view(compiled(6)));
    const land = await beginEnhanced(approveForm(root)!);
    await settle();
    expect(alerts(root, MISMATCH)).toHaveLength(0);
    const ok = result(200, 'Revision 6 approved.', 'success');
    await land(ok);
    props.form = ok.data;
    await settle();
    expect(alerts(root, MISMATCH)).toHaveLength(0);
    expect(step(root)!.textContent).toContain('Revision 6 approved.');
  });

  it('is hidden once a read shows the current revision approved, and does not come back with the next revision', async () => {
    const { root, props, reload } = await open();
    await press(root, props, result(409, MISMATCH));
    await reload(view(compiled(6, { pending: false, approvedRevision: 6 })));
    expect(alerts(root, MISMATCH)).toHaveLength(0);
    await reload(view(compiled(7, { approvedRevision: 6 })));
    expect(alerts(root, MISMATCH)).toHaveLength(0);
  });

  it('is not carried to another Agent, and not restored on return', async () => {
    const { root, props, reload } = await open();
    await press(root, props, result(409, MISMATCH));
    await reload(view(compiled(5)), { agentId: 'b' });
    expect(alerts(root, MISMATCH)).toHaveLength(0);
    await reload(view(compiled(5)));
    expect(alerts(root, MISMATCH)).toHaveLength(0);
  });

  it('an answer that arrives after the reader left is not shown, there or on return', async () => {
    const { root, reload } = await open();
    const land = await beginEnhanced(approveForm(root)!);
    await reload(view(compiled(5)), { agentId: 'b' });
    await land(result(409, MISMATCH));
    await settle();
    expect(alerts(root, MISMATCH)).toHaveLength(0);
    await reload(view(compiled(5)));
    expect(alerts(root, MISMATCH)).toHaveLength(0);
  });

  it('a second press while the first is held is cancelled, and one refusal is shown', async () => {
    const { root, props } = await open();
    const land = await beginEnhanced(approveForm(root)!);
    expect((await submitEnhanced(approveForm(root)!)).cancelled).toBe(true);
    const refused = result(409, MISMATCH);
    await land(refused);
    props.form = refused.data;
    await settle();
    expect(alerts(root, MISMATCH)).toHaveLength(1);
  });

  it('a reload that fails leaves the refusal up and nothing unhandled', async () => {
    const { root, props } = await open();
    navigationHooks.onInvalidateAll = () => Promise.reject(new Error('reload failed'));
    const unhandled = await captureUnhandledRejections(() => press(root, props, result(409, MISMATCH)));
    expect(alerts(root, MISMATCH)).toHaveLength(1);
    expect(unhandled).toEqual([]);
  });

  const tabButton = (root: HTMLElement, name: string) => [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === name)!;
  async function goTo(root: HTMLElement, name: string) { tabButton(root, name).click(); await settle(); }

  it.each([[409, MISMATCH], [403, DENIED], [404, GONE]])('a %s refusal is not carried to another tab, and not restored on return', async (status, text) => {
    const { root, props } = await open();
    await press(root, props, result(status, text));
    await goTo(root, 'Profile');
    expect(alerts(root, text)).toHaveLength(0);
    await goTo(root, 'Boot prompt');
    expect(root.textContent).not.toContain(text);
  });

  it.each(['source', 'compiled-only'])('is dropped by an approved read in %s mode', async (mode) => {
    const { root, props, reload } = await open();
    await press(root, props, result(409, MISMATCH));
    await reload({ ...view(compiled(6, { pending: false, approvedRevision: 6 })), mode } as BootSourceView);
    expect(root.textContent).not.toContain(MISMATCH);
  });

  it('an answer to Agent a that arrives after a, b, a again is not shown', async () => {
    const { root, reload } = await open();
    const form = approveForm(root)!;
    const land = await beginEnhanced(form);
    await reload(view(compiled(5)), { agentId: 'b' });
    await reload(view(compiled(5)));
    // The old answer is delivered as kit would: not at all if the request was aborted.
    await land(result(409, MISMATCH));
    await settle();
    expect(root.textContent).not.toContain(MISMATCH);
  });

  it('one request per press: none from a second press while it is out, none from the refusal or the reload', async () => {
    const { root, props, reload } = await open();
    const { vi } = await import('vitest');
    const posts: string[] = [];
    let answer: ((r: ReturnType<typeof result>) => Promise<void>) | undefined;
    const post = (url: string, body?: FormData) => posts.push(`${String(url).split('?/')[1]} ${body?.get('nodeId')}@${body?.get('revision')}`);
    // A POST the page's own code made, outside a form submit, counts too.
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') post(url, init.body as FormData | undefined);
      return { ok: false, json: async () => ({}) };
    }));
    // What kit does with a submit: run the callback and, unless it cancelled, send the request.
    const kit = async (event: Event) => {
      event.preventDefault();
      const form = event.target as HTMLFormElement;
      let cancelled = false;
      let body: FormData | undefined;
      const land = await beginEnhanced(form, { onCancel: () => (cancelled = true), onSend: (sent) => (body = sent) });
      if (cancelled) return;
      answer = land;
      post(form.getAttribute('action')!, body);
    };
    document.addEventListener('submit', kit);
    const requestSubmit = vi.spyOn(HTMLFormElement.prototype, 'requestSubmit').mockImplementation(function (this: HTMLFormElement) {
      this.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    try {
      approveForm(root)!.requestSubmit();
      await settle();
      approveForm(root)!.requestSubmit();
      await settle();
      expect(posts).toEqual(['approveBootPrompt c1@5']);
      // The page's own `invalidateAll` is what brings revision 6 in.
      let reloaded: Promise<void> | undefined;
      navigationHooks.onInvalidateAll = () => (reloaded = reload(view(compiled(6))));
      const refused = result(409, MISMATCH);
      await answer!(refused);
      props.form = refused.data;
      await settle();
      expect(navigationCalls.filter((c) => c.fn === 'invalidateAll')).toHaveLength(1);
      await reloaded;
      props.form = null;
      await settle();
      expect(posts).toHaveLength(1);
      approveForm(root)!.requestSubmit();
      await settle();
      expect(posts).toEqual(['approveBootPrompt c1@5', 'approveBootPrompt c1@6']);
    } finally { document.removeEventListener('submit', kit); requestSubmit.mockRestore(); vi.unstubAllGlobals(); }
  });

  it.each([
    ['a 409', result(409, MISMATCH), MISMATCH],
    ['a 403', result(403, DENIED), DENIED],
    ['a 404', result(404, GONE), GONE],
    ['a success', result(200, 'Revision 5 approved.', 'success'), 'Revision 5 approved.'],
  ])('%s that arrives while the tab is hidden is not there on return, and the page still reloads', async (_n, late, text) => {
    const { root } = await open();
    const land = await beginEnhanced(approveForm(root)!);
    await goTo(root, 'Profile');
    await land(late);
    await settle();
    expect(tabButton(root, 'Profile').getAttribute('aria-selected')).toBe('true');
    await goTo(root, 'Boot prompt');
    expect(root.textContent).not.toContain(text);
    // Whatever the server did with the press, the panel reads it back.
    expect(navigationCalls.filter((c) => c.fn === 'invalidateAll')).toHaveLength(1);
    expect(approveForm(root)!.querySelector('button')!.disabled).toBe(false);
  });

  it('a refusal that arrives after the reader came back to the tab is shown', async () => {
    const { root, props } = await open();
    const land = await beginEnhanced(approveForm(root)!);
    await goTo(root, 'Profile');
    await goTo(root, 'Boot prompt');
    const refused = result(403, DENIED);
    await land(refused);
    props.form = refused.data;
    await settle();
    expect(alerts(root, DENIED)).toHaveLength(1);
  });

  it('after a press that was left, the next press shows its own refusal', async () => {
    const { root, props } = await open();
    const land = await beginEnhanced(approveForm(root)!);
    await goTo(root, 'Profile');
    await land(result(409, MISMATCH));
    await goTo(root, 'Boot prompt');
    await press(root, props, result(403, DENIED));
    expect(alerts(root, DENIED)).toHaveLength(1);
  });
});
