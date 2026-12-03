import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { setStubPage } from '$lib/test/stubs/app-stores';
import { resetNavigationGuards } from '$lib/test/stubs/app-navigation';
import { updateSignatureSchema } from './schema';
import Page from './+page.svelte';

const VIEWER = 'u1';

function worker(id: string, heldByUserId: string | null) {
  return {
    hasLiveSession: false,
    id, appId: 'app-1', agentId: 'agent-1', name: `Worker ${id}`, slug: id, urn: `hrn:worker:a.com:team:${id}`,
    role: 'engineer', prompt: 'P', memoryId: null, retiredAt: null,
    heldByUserId, heldAt: heldByUserId ? '2026-10-21T00:00:00Z' : null, createdAt: '1789430400000',
    agent: { id: 'agent-1', name: 'Engineer', urn: 'hrn:agent:a.com:engineer', },
    app: { id: 'app-1', name: 'Team', urn: 'hrn:app:a.com:team', organizationId: 'org-1' },
  };
}

async function dataFor(w: ReturnType<typeof worker>, canManageWorkerApp: boolean | null) {
  return {
    worker: w,
    user: { id: VIEWER },

    signatureForm: await superValidate({}, zod4(updateSignatureSchema), { errors: false }),
    initialTab: 'briefing', initialView: null,
    workerSessions: [], sessionsTruncated: false, worklog: [], worklogTotal: 0,
    bootPointer: { ok: true, ref: null, deleted: null },
    canManageWorkerApp,
    bootPointerKey: w.id,
  };
}

const mounted: Array<Mounted<Record<string, unknown>>> = [];
beforeEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  resetNavigationGuards();
  setStubPage('https://example.test/app/workers/w-a?tab=briefing', { id: 'w-a' });
});

async function mountWorker(props: Record<string, unknown>) {
  const m = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await tick(2);
  return m.target;
}
const pointerForm = (root: HTMLElement) => root.querySelector<HTMLFormElement>('form[action*="/setBootPrompt"]');
const input = (root: HTMLElement) => root.querySelector<HTMLInputElement>('#worker-boot-pointer-node-ref');

afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); vi.unstubAllGlobals(); });
describe('portal#1666 real worker page', () => {
  it('offers the App manager compile and empty source in Boot briefing', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: unknown) => {
      const url = String(input);
      if (!url.includes('/app/boot-prompt?') || !url.includes('worker=w-a')) throw new Error('unexpected endpoint');
      return { ok: true, json: async () => ({ key: 'workerCompile:w-a:app-1:agent-1', compiled: null, source: null, canStart: true, pointerMatches: null }) };
    }));
    const root = await mountWorker({ data: await dataFor(worker('w-a', null), true), form: null });
    await tick(8);
    expect(root.querySelector('[data-install-compile]')).not.toBeNull();
    expect(root.textContent).toContain('Update the prompt');
    expect(root.textContent).toContain('Start an empty source for this worker');
  });

  // portal#2970: the arms of the real page that the one case above does not reach.
  const KEY = (id: string) => `workerCompile:${id}:app-1:agent-1`;
  const view = (id: string) => ({ key: KEY(id), compiled: { id: `c-${id}`, urn: `hrn:node:a.com:install:boot:${id}`, revision: 3, content: `prompt ${id}`, pending: false, lint: null }, source: null, canStart: false, pointerMatches: true });
  const servedRecord = (id: string) => ({
    id: `rec-${id}`, kind: 'BIND', ordinal: 1, pointerLevel: 'WORKER', servedAt: '2026-11-04T10:00:00.000Z', servedRevSeq: 7, provenanceRevSeq: 7, pruned: false,
    compiledContentHash: 'hash-abc', variables: {}, node: { urn: `hrn:node:a.com:install:served:${id}`, name: `Served ${id}` },
    provenance: { items: [], total: 0, offset: 0 }, lint: { items: [], total: 0, nextCursor: null },
  });
  function stubEndpoints(writes: string[] = [], over: Record<string, unknown> = {}) {
    vi.stubGlobal('fetch', vi.fn(async (input: unknown, init?: RequestInit) => {
      const url = new URL(String(input), 'https://example.test');
      if (url.pathname === '/api/served-prompts') return { ok: true, json: async () => ({ items: [servedRecord(url.searchParams.get('refId') ?? url.searchParams.get('ref') ?? 'w')], total: 1, offset: 0 }) };
      if (url.pathname !== '/app/boot-prompt') return { ok: true, json: async () => ({}) };
      if (init?.method === 'POST') { writes.push(String(init.body)); return { ok: true, json: async () => ({ ok: true, key: KEY(JSON.parse(String(init.body)).owner.worker), text: 'Built revision 3.' }) }; }
      return { ok: true, json: async () => ({ ...view(url.searchParams.get('worker') ?? 'w'), ...over }) };
    }));
  }
  const buttons = (root: HTMLElement) => [...root.querySelectorAll<HTMLButtonElement>('[data-install-compile] button')].map(b => b.textContent?.trim());

  const START = 'Start an empty source for this worker';
  const emptySource = { compiled: null, source: null, canStart: true };
  it('shows no compile control and no empty-source action to a viewer who does not manage the worker’s App', async () => {
    stubEndpoints([], emptySource);
    const root = await mountWorker({ data: await dataFor(worker('w-a', null), false), form: null });
    await tick(8);
    expect(root.querySelector('[data-install-compile]')).not.toBeNull();
    expect(buttons(root)).not.toContain('Update the prompt');
    expect(buttons(root)).not.toContain(START);
  });
  it('offers the empty-source action to the manager when the worker has no source (the arm the viewer test refuses)', async () => {
    stubEndpoints([], emptySource);
    const root = await mountWorker({ data: await dataFor(worker('w-a', null), true), form: null });
    await tick(8);
    expect(buttons(root)).toContain(START);
  });
  it('shows no compile control while impersonating, even for a manager', async () => {
    stubEndpoints([], emptySource);
    const root = await mountWorker({ data: { ...(await dataFor(worker('w-a', null), true)), impersonation: { id: 'u9' } }, form: null });
    await tick(8);
    expect(root.querySelector('[data-install-compile]')).not.toBeNull();
    expect(buttons(root)).not.toContain('Update the prompt');
    expect(buttons(root)).not.toContain(START);
  });
  it('offers the control to the manager who is not impersonating (the arm the two above refuse)', async () => {
    stubEndpoints();
    const root = await mountWorker({ data: await dataFor(worker('w-a', null), true), form: null });
    await tick(8);
    expect(buttons(root)).toContain('Update the prompt');
  });
  it('shows the served prompt record for this worker in the Boot briefing', async () => {
    stubEndpoints();
    const root = await mountWorker({ data: await dataFor(worker('w-a', null), true), form: null });
    await tick(12);
    const details = root.querySelector('[data-testid="served-prompt-details"]');
    expect(details).not.toBeNull();
    expect(details!.textContent).toContain('Served prompt');
    expect(details!.textContent).toContain('Served w-a');
  });
  it('switching worker A to B drops A’s notice and shows B’s prompt and served record', async () => {
    const writes: string[] = [];
    stubEndpoints(writes);
    const props = reactiveProps({ data: await dataFor(worker('w-a', null), true), form: null } as Record<string, unknown>);
    const root = await mountWorker(props);
    await tick(8);
    [...root.querySelectorAll<HTMLButtonElement>('[data-install-compile] button')].find(b => b.textContent === 'Update the prompt')!.click();
    await tick(12);
    expect(writes).toHaveLength(1);
    expect(root.querySelector('[data-install-compile] [role=status]')!.textContent).toBe('Built revision 3.');
    setStubPage('https://example.test/app/workers/w-b?tab=briefing', { id: 'w-b' });
    props.data = { ...(await dataFor(worker('w-b', null), true)), bootPointerKey: 'w-b' };
    flushSync();
    await tick(12);
    const panel = root.querySelector('[data-install-compile]')!;
    expect(panel.getAttribute('data-install-compile')).toBe(KEY('w-b'));
    expect(panel.querySelector('[role=status]')!.textContent).toBe('');
    expect(panel.textContent).toContain('prompt w-b');
    expect(panel.textContent).not.toContain('prompt w-a');
    expect(buttons(root)).toContain('Update the prompt');
    expect(root.querySelector('[data-install-compile] button:disabled')).toBeNull();
    expect(root.querySelector('[data-testid="served-prompt-details"]')!.textContent).toContain('Served w-b');
    expect(root.querySelector('[data-testid="served-prompt-details"]')!.textContent).not.toContain('Served w-a');
  });
  it('a write still pending for worker A answers after the switch to B and never lands on B’s panel', async () => {
    let answerA: ((v: unknown) => void) | null = null;
    vi.stubGlobal('fetch', vi.fn(async (input: unknown, init?: RequestInit) => {
      const url = new URL(String(input), 'https://example.test');
      if (url.pathname === '/api/served-prompts') return { ok: true, json: async () => ({ items: [], total: 0, offset: 0 }) };
      if (init?.method === 'POST') return new Promise(resolve => { answerA = () => resolve({ ok: true, json: async () => ({ ok: true, key: KEY('w-a'), text: 'Built revision 3.' }) }); });
      return { ok: true, json: async () => view(url.searchParams.get('worker') ?? 'w') };
    }));
    const props = reactiveProps({ data: await dataFor(worker('w-a', null), true), form: null } as Record<string, unknown>);
    const root = await mountWorker(props);
    await tick(8);
    [...root.querySelectorAll<HTMLButtonElement>('[data-install-compile] button')].find(b => b.textContent === 'Update the prompt')!.click();
    await tick(4);
    expect(answerA).not.toBeNull(); // the POST for A reached the stub and is still pending
    setStubPage('https://example.test/app/workers/w-b?tab=briefing', { id: 'w-b' });
    props.data = { ...(await dataFor(worker('w-b', null), true)), bootPointerKey: 'w-b' };
    flushSync();
    await tick(10);
    answerA!(null);
    await tick(10);
    const panel = root.querySelector('[data-install-compile]')!;
    expect(panel.getAttribute('data-install-compile')).toBe(KEY('w-b'));
    expect(panel.querySelector('[role=status]')!.textContent).toBe('');
    expect(buttons(root)).toContain('Update the prompt');
    expect(root.querySelector('[data-install-compile] button:disabled')).toBeNull();
  });
});
