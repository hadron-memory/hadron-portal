import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRawSnippet } from 'svelte';
import { mountComponent, tick } from '$lib/test/mountComponent';
import { resetStubPage, setStubPage } from '$lib/test/stubs/app-stores';
import Layout from './+layout.svelte';

/**
 * portal#2322 — the placement: the dark-team banner hangs on the App layout,
 * so it shows on the App's own page and every child route under it
 * (tasks, tasks/new, tasks/[taskId], runs, runs/[runId], automations/*,
 * grants, metrics, questions, secrets/[secretId]). The banner's own behaviour
 * is pinned in DarkTeamBanner.client.test.ts; this pins that the layout mounts
 * it with the route's appId and still renders the page below it.
 */
const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  resetStubPage();
});

describe('App layout (+layout.svelte under /app/apps/[appId])', () => {
  it('mounts the banner read for the route\'s appId above the page content', async () => {
    setStubPage('http://x/app/apps/app-9/tasks', { appId: 'app-9' });
    fetchMock.mockResolvedValue({ ok: true, json: () => Promise.resolve({ kind: 'ok', value: { appId: 'app-9', dark: true, episodeStart: new Date().toISOString(), windowSeconds: 1800, workers: [] } }) });
    const children = createRawSnippet(() => ({ render: () => '<p data-testid="layout-child">page</p>' }));
    const m = mountComponent(Layout, { children });
    await tick();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(fetchMock.mock.calls[0][0]).toBe('/app/apps/app-9/team-health');
    await vi.waitFor(() => expect(document.querySelector('[data-testid="dark-team-banner"]')).toBeTruthy());
    expect(document.querySelector('[data-testid="layout-child"]')).toBeTruthy();
    m.unmount();
  });
});
