/**
 * portal#2751 slice 5: the boot-prompt compile and approve forms, the node storage form and the worker signature
 * form name an `onError`. A POST that never got an answer must show that form's own unknown-outcome copy
 * ("You can try again": each is safe to repeat), never the transport text, and the form must submit again.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { resetStubPage, setStubPage } from '$lib/test/stubs/app-stores';
import { resetNavigationGuards } from '$lib/test/stubs/app-navigation';
import { submitEnhanced, submitEnhancedWithResult, resetKitAppliedResults } from '$lib/test/stubs/app-forms';
import BootSource from './agents/[id]/BootPromptSource.svelte';
import { bootCompileSchema, bootApproveSchema } from './agents/[id]/schema';
import StorageForm from './memories/[id]/nodes/[nodeId]/NodeStorageForm.harness.svelte';
import { NODE_STORAGE_FORM_ID, nodeStorageSchema } from './memories/[id]/nodes/[nodeId]/storage-schema';
import WorkerPage from './workers/[id]/+page.svelte';
import { updateSignatureFormId, updateSignatureSchema } from './workers/[id]/schema';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  resetStubPage();
  resetKitAppliedResults();
  resetNavigationGuards();
  vi.unstubAllGlobals();
});

const networkFailure = () => ({ type: 'error', status: 500, error: new TypeError('Failed to fetch') }) as never;

async function mountBootSource() {
  setStubPage('https://example.test/app/agents/a?tab=boot-prompt', { id: 'a' });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ page: { items: [], total: 0, offset: 0, hasMore: false, pruned: false } }) }));
  const compileInitial = await superValidate({}, zod4(bootCompileSchema), { id: 'compile', errors: false });
  const approveInitial = await superValidate({ nodeId: 'c', revision: 3 }, zod4(bootApproveSchema), { id: 'approve', errors: false });
  const compiled = { id: 'c', urn: 'hrn:node:example.com:sys:boot:compiled', memoryId: 'sys', revision: 3, content: 'compiled', pending: true, approvedRevision: null, lint: null };
  const source = { id: 's', urn: 'hrn:node:example.com:sys:boot:source', memoryId: 'sys', revision: 1, content: 'source', approval: { state: 'NOT_APPROVED', tone: 'neutral', approval: null, canApprove: true } };
  return mountComponent(BootSource as never, { agentId: 'a', source, compiled, compileInitial, approveInitial, canManage: true } as never) as Mounted<Record<string, unknown>>;
}

async function mountStorage(onTransportError?: (error: unknown) => void) {
  setStubPage('https://example.test/app/memories/mem-1/nodes/n1?tab=properties', { id: 'mem-1', nodeId: 'n1' });
  const node = {
    id: 'n1', memoryId: 'mem-1', loc: 'n1', name: 'N1', nodeType: 'info', alias: null, description: null, abstract: null, content: '', seq: null,
    tags: [], data: null, ownerRepo: null, objectType: null, isRunnable: false, properties: null, outgoingEdges: [], incomingEdges: [], createdAt: '', updatedAt: '',
  };
  const seed = await superValidate({ isRunnable: false, objectType: '', propertiesJson: '' }, zod4(nodeStorageSchema), { errors: false, id: NODE_STORAGE_FORM_ID });
  return mountComponent(StorageForm as never, { data: { node, graph: { id: 'mem-1', schema: null, urn: 'hrn:mem:x:m', name: 'M' }, form: seed }, form: null, onTransportError } as never) as Mounted<Record<string, unknown>>;
}

async function mountSignature() {
  setStubPage('https://example.test/app/workers/w-a?tab=briefing', { id: 'w-a' });
  const SIG = '— [{{worker.name}}]({{worker.url}})';
  const worker = {
    hasLiveSession: false, id: 'w-a', appId: 'app-1', agentId: 'agent-1', name: 'Dara', slug: 'dara', urn: 'hrn:worker:hadronmemory.com:team:dara', role: 'engineer',
    prompt: null, memoryId: null, retiredAt: null, heldByUserId: null, heldAt: null, createdAt: '1789430400000',
    agent: { id: 'agent-1', name: 'Engineer', urn: 'hrn:agent:x:engineer' }, app: { id: 'app-1', name: 'Team', urn: 'hrn:app:x:team', organizationId: 'org-1' },
    reportsToWorkerId: null, reportsToRetired: false, reportsTo: null, signature: SIG, trailer: '',
  };
  const signatureForm = await superValidate({ signature: SIG, trailer: '', signatureBase: SIG, trailerBase: '' }, zod4(updateSignatureSchema), { errors: false, id: updateSignatureFormId('w-a') });
  return mountComponent(WorkerPage as never, {
    data: { worker, signatureForm, initialTab: 'briefing', initialView: null, workerSessions: [], sessionsTruncated: false, worklog: [], worklogTotal: 0 }, form: undefined,
  } as never) as Mounted<Record<string, unknown>>;
}

const cases = [
  ['boot prompt compile', mountBootSource, 'form[action="?/compileBootPrompt"]', 'the prompt was compiled'],
  ['boot prompt approve', mountBootSource, 'form[action="?/approveBootPrompt"]', 'the revision was approved'],
  ['node storage', mountStorage, 'form[action="?/updateStorage"]', 'your changes were saved'],
  ['worker signature', mountSignature, 'form[action*="updateSignature"]', 'the signature was saved'],
] as const;

describe('a change form whose POST fails at the network layer', () => {
  for (const [name, mount, selector, what] of cases) {
    it(`${name}: shows the unknown-outcome copy, not the transport text, and can submit again`, async () => {
      const m = await mount();
      mounted.push(m);
      await tick(4);
      flushSync();
      const form = m.target.querySelector<HTMLFormElement>(selector)!;
      expect(form).not.toBeNull();
      const thrown: unknown[] = [];
      await submitEnhancedWithResult(form, networkFailure()).catch((e) => thrown.push(e));
      await tick(3);
      expect(thrown).toEqual([]);
      expect(m.target.textContent).toContain(`We couldn't confirm that ${what}. You can try again.`);
      expect(m.target.textContent).not.toContain('Failed to fetch');
      expect((await submitEnhanced(form)).cancelled).toBe(false);
    });
  }
});

describe('the node storage form hands the unanswered POST\u2019s error to its page', () => {
  it('calls onTransportError with the error, so the page can keep the raw text off its banner', async () => {
    const seen: unknown[] = [];
    const m = await mountStorage((e) => seen.push(e));
    mounted.push(m);
    await tick(4);
    flushSync();
    const failure = networkFailure();
    await submitEnhancedWithResult(m.target.querySelector<HTMLFormElement>('form[action="?/updateStorage"]')!, failure);
    await tick(3);
    expect(seen).toEqual([(failure as { error: unknown }).error]);
  });
});
