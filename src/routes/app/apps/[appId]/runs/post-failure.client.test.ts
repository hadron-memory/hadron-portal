/**
 * portal#2751 slice 12: the Runs panel's Run form and the run page's Stop form name an `onError`. A POST that
 * never got an answer shows that form's own unknown-outcome copy, never the transport text, and the form
 * submits again. Starting a run is a create (the person checks the Runs list first); stopping is safe to repeat.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { setStubPage } from '$lib/test/stubs/app-stores';
import { submitEnhanced, submitEnhancedWithResult, resetKitAppliedResults } from '$lib/test/stubs/app-forms';
import { cancelAppRunSchema } from './[runId]/schema';
import { runAppFlowSchema } from './schema';
import Panel from './AppRunsPanel.svelte';
import RunPage from './[runId]/+page.svelte';

let mounted: Mounted<Record<string, unknown>> | undefined;
beforeEach(() => setStubPage('http://localhost/app/apps/app-1?tab=runs', { appId: 'app-1' }));
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  document.body.replaceChildren();
  resetKitAppliedResults();
  vi.restoreAllMocks();
});

const networkFailure = () => ({ type: 'error', status: 500, error: new TypeError('Failed to fetch') }) as never;

async function failAndRetry(form: HTMLFormElement, copy: string) {
  const thrown: unknown[] = [];
  await submitEnhancedWithResult(form, networkFailure()).catch((e) => thrown.push(e));
  await tick(3);
  expect(thrown).toEqual([]);
  expect(document.body.textContent).toContain(copy);
  expect(document.body.textContent).not.toContain('Failed to fetch');
  expect((await submitEnhanced(form)).cancelled).toBe(false);
}

describe('the Runs panel Run form whose POST fails at the network layer', () => {
  it('is a create: says to check the Runs list first', async () => {
    const flow = { entry: { id: 'n1', memoryId: 'm1', loc: 'flows:one', name: 'Flow One', urn: 'hrn:node:acme.com:flows:flows:one' }, branchCount: 1, stepCount: 1 };
    mounted = mountComponent(Panel as never, {
      data: {
        app: { id: 'app-1', name: 'Digest', organizationId: 'org-1' },
        runs: [], total: 0, page: 1, pageSize: 20, status: null, statuses: [], sort: 'createdAt', dir: 'desc', failed: false,
        flows: [flow], flowsPage: { offset: 0, count: 1, total: 1, firstHref: null, previousHref: null, nextHref: null },
        runForm: await superValidate(zod4(runAppFlowSchema), { errors: false }), runAgents: null,
      },
      form: null,
    } as never) as Mounted<Record<string, unknown>>;
    await tick(5);
    await failAndRetry(mounted.target.querySelector<HTMLFormElement>('form[action="?tab=runs&/run"]')!, "We couldn't confirm that the run was created. Check the Runs list before you try again");
  });
});

describe('the run page Stop form whose POST fails at the network layer', () => {
  it('is a change that is safe to repeat', async () => {
    setStubPage('http://localhost/app/apps/app-1/runs/run-1', { appId: 'app-1', runId: 'run-1' });
    mounted = mountComponent(RunPage as never, {
      data: {
        app: { id: 'app-1', name: 'Digest', organizationId: 'org-1' },
        run: {
          id: 'run-1', organizationId: 'org-1', appId: 'app-1', status: 'RUNNING', entryNodeUrn: 'hrn:node:acme.com:flows:classify', triggerKind: 'MANUAL',
          eventData: null, failure: null, curNodeUrn: null, attempts: 1, startedAt: '2026-10-01T10:00:00.000Z', finishedAt: null, createdAt: '2026-10-01T09:59:00.000Z',
        },
        envelope: null, envelopeSupported: true, trail: { runId: 'run-1', supported: true, raw: [] },
        cancelForm: await superValidate(zod4(cancelAppRunSchema), { errors: false }),
      },
      form: null,
    } as never) as Mounted<Record<string, unknown>>;
    await tick(5);
    [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('Stop this run'))!.click();
    await tick(3);
    const form = document.querySelector<HTMLFormElement>('form[action="?/cancel"]');
    expect(form).not.toBeNull();
    await failAndRetry(form!, "We couldn't confirm that the run was stopped. You can try again.");
  });
});
