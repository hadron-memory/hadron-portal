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

  // SvelteKit reuses this layout when [appId] changes: without the
  // reset, App 1's dark banner would show on App 2 — with App 2's roster link —
  // until App 2's own read landed. App 2's read stays
  // PENDING here, so the banner vanishing can only be the reset, not the new
  // answer replacing it.
  it('resets on an App switch: the banner for one App never shows on another', async () => {
    const darkOk = (appId: string) => ({ ok: true, json: () => Promise.resolve({ kind: 'ok', value: { appId, dark: true, episodeStart: new Date().toISOString(), windowSeconds: 1800, workers: [] } }) });
    let releaseB!: (v: unknown) => void;
    fetchMock
      .mockImplementationOnce(() => Promise.resolve(darkOk('app-1')))
      .mockImplementationOnce(() => new Promise((r) => { releaseB = r; }));
    const children = createRawSnippet(() => ({ render: () => '<p data-testid="layout-child">page</p>' }));

    setStubPage('http://x/app/apps/app-1/tasks', { appId: 'app-1' });
    const m = mountComponent(Layout, { children });
    await vi.waitFor(() => expect(document.querySelector('[data-testid="dark-team-banner"]')).toBeTruthy()); // app-1 is dark
    setStubPage('http://x/app/apps/app-2/tasks', { appId: 'app-2' });
    await vi.waitFor(() => expect(fetchMock.mock.calls[1]?.[0]).toBe('/app/apps/app-2/team-health'));
    await tick(3); // let the reset land while app-2's answer is still in flight
    expect(document.querySelector('[data-testid="dark-team-banner"]')).toBeNull(); // the reset, not a new answer
    releaseB(darkOk('app-2'));
    // A positive signal: app-2's own dark answer rendered, with app-2's roster link — so it was processed, clean.
    await vi.waitFor(() => expect(document.querySelector('[data-testid="dark-team-banner"] a')?.getAttribute('href')).toBe('/app/apps/app-2?tab=staff'));
    expect(document.querySelector('[data-testid="dark-team-banner-unknown"]')).toBeNull();
    m.unmount();
  });

  it('an in-flight answer from the App being left never lands on the one being entered', async () => {
    const darkOk = (appId: string) => ({ ok: true, json: () => Promise.resolve({ kind: 'ok', value: { appId, dark: true, episodeStart: new Date().toISOString(), windowSeconds: 1800, workers: [] } }) });
    let releaseA!: (v: unknown) => void;
    let releaseB!: (v: unknown) => void;
    fetchMock.mockImplementationOnce(() => new Promise((r) => { releaseA = r; })).mockImplementationOnce(() => new Promise((r) => { releaseB = r; }));
    const children = createRawSnippet(() => ({ render: () => '<p data-testid="layout-child">page</p>' }));

    setStubPage('http://x/app/apps/app-1/tasks', { appId: 'app-1' });
    const m = mountComponent(Layout, { children });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    setStubPage('http://x/app/apps/app-2/tasks', { appId: 'app-2' });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls[1][0]).toBe('/app/apps/app-2/team-health');
    releaseA(darkOk('app-1')); // app-1's dark answer arrives after the switch
    await tick(3);
    expect(document.querySelector('[data-testid="dark-team-banner"]')).toBeNull(); // stale: discarded
    releaseB(darkOk('app-2')); // app-2's own dark answer renders
    await vi.waitFor(() => expect(document.querySelector('[data-testid="dark-team-banner"]')).toBeTruthy());
    m.unmount();
  });
});
