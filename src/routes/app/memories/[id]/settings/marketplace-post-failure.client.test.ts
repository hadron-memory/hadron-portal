/**
 * portal#2751 slice 13: the marketplace-listing card names an `onError`. A save POST that never got an answer
 * shows the unknown-outcome copy, never the transport text, and the card submits again.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { setStubPage, page } from '$lib/test/stubs/app-stores';
import { submitEnhanced, submitEnhancedWithResult, resetKitAppliedResults } from '$lib/test/stubs/app-forms';
import { OWNER, OWNER_ID, settingsForms, settingsGraph } from './settings-page.fixture';

vi.mock('$app/environment', () => ({ browser: true, dev: false, building: false, version: 'test' }));

import Page from './+page.svelte';

let mounted: Mounted<Record<string, unknown>> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  document.body.replaceChildren();
  resetKitAppliedResults();
  vi.restoreAllMocks();
});

const networkFailure = () => ({ type: 'error', status: 500, error: new TypeError('Failed to fetch') }) as never;

describe('the marketplace listing card whose save POST fails at the network layer', () => {
  it('shows the unknown-outcome copy, not the transport text, and can submit again', async () => {
    const graph = settingsGraph({ visibility: 'PUBLIC' });
    const forms = await settingsForms(graph);
    const props = reactiveProps<Record<string, unknown>>({
      data: {
        graph, user: OWNER, ownerUserId: OWNER_ID,
        owner: { id: OWNER_ID, handle: 'holger', name: 'Holger' },
        org: { id: 'org-1', members: [{ user: { id: OWNER_ID }, role: 'ADMIN' }] },
        allOrgs: [], transferCanDelete: false, canWriteMemory: true, canManageMemory: true,
        ...forms,
      } as never,
      form: null as never,
    });
    setStubPage('http://localhost/app/memories/mem-1/settings', { id: 'mem-1' });
    page.update((p) => ({ ...p, data: props.data as Record<string, unknown> }));
    mounted = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
    await tick();
    const form = document.querySelector<HTMLFormElement>('form[action="?/updateMarketplaceListing"]');
    expect(form).not.toBeNull();
    const thrown: unknown[] = [];
    await submitEnhancedWithResult(form!, networkFailure()).catch((e) => thrown.push(e));
    await tick(3);
    expect(thrown).toEqual([]);
    expect(document.body.textContent).toContain("We couldn't confirm that the listing was saved. You can try again.");
    expect(document.body.textContent).not.toContain('Failed to fetch');
    expect((await submitEnhanced(form!)).cancelled).toBe(false);
  });
});
