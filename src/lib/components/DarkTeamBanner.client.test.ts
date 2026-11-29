import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { captureUnhandledRejections, mountComponent, tick } from '$lib/test/mountComponent';
import DarkTeamBanner, { DARK_TEAM_BANNER_REFRESH_MS } from './DarkTeamBanner.svelte';

/**
 * portal#2322 — the dark-team banner, mounted (client lane on purpose: the
 * fetch and the refresh interval live in onMount, which a server render never
 * runs).
 *
 * Pins the gate's three readings: (1) the banner shows exactly when the
 * server says `dark` — never a portal-side decision; (2) a refused viewer is
 * told NOTHING (no banner, no toast, no error) — pinned with the `hidden`
 * refusal, not only with `dark: false`; (3) it is never dismissable while the
 * episode is open. Plus the issue's acceptance: it clears on the next refresh
 * after `team.recovered`, and unmount tears the interval down.
 */
const fetchMock = vi.fn();

const health = (over: Record<string, unknown> = {}) => ({
  appId: 'app-1',
  dark: false,
  episodeStart: null,
  windowSeconds: 1800,
  workers: [],
  ...over,
});
const body = (read: unknown) => ({ ok: true, json: () => Promise.resolve(read) });
const openEpisode = () =>
  health({
    dark: true,
    episodeStart: new Date(Date.now() - 8_010_000).toISOString(),
    workers: [{ workerId: 'w1', role: 'portal-engineer', oldestWakeAgeSeconds: 30 }, { workerId: 'w2', role: null, oldestWakeAgeSeconds: null }, { workerId: 'w3', role: 'coordinator', oldestWakeAgeSeconds: 900 }],
  });

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const mount = () => mountComponent(DarkTeamBanner, { appId: 'app-1' });
const settle = async () => {
  await tick();
  // Cross a frame (rAF + its zero timeout): the deferFirst region fills after the first paint.
  await vi.advanceTimersByTimeAsync(25);
};
const banner = () => document.querySelector('[data-testid="dark-team-banner"]');
const unknownBanner = () => document.querySelector('[data-testid="dark-team-banner-unknown"]');

describe('DarkTeamBanner', () => {
  it('shows the red banner for an open episode: start with zone, how long, counts and ages, roster link', async () => {
    fetchMock.mockResolvedValue(body({ kind: 'ok', value: openEpisode() }));
    const m = mount();
    await settle();
    const el = banner();
    expect(el).toBeTruthy();
    const text = el!.textContent ?? '';
    expect(text).toContain('2h 13m');
    expect(text).toContain('since');
    expect(text).toContain('2 workers');
    expect(text).toContain('oldest');
    expect(text).toContain('15m');
    const link = el!.querySelector('a');
    expect(link?.getAttribute('href')).toBe('/app/apps/app-1?tab=staff');
    expect(unknownBanner()).toBeNull();
    m.unmount();
  });

  it('is absent while the team is not dark (the server said so)', async () => {
    fetchMock.mockResolvedValue(body({ kind: 'ok', value: health() }));
    const m = mount();
    await settle();
    expect(banner()).toBeNull();
    expect(unknownBanner()).toBeNull();
    m.unmount();
  });

  it('is absent for a refused viewer — the hidden refusal shows nothing, not an error (gate reading 2)', async () => {
    fetchMock.mockResolvedValue(body({ kind: 'hidden' }));
    const m = mount();
    await settle();
    expect(banner()).toBeNull();
    expect(unknownBanner()).toBeNull();
    // A substring of the amber unknown text that would really match if it rendered
    // (the rendered copy uses a curly apostrophe; don't needle on the apostrophe).
    expect(document.body.textContent).not.toContain('whether this team is dark');
    m.unmount();
  });

  it('says it could not check on a failed read — never that the team is fine', async () => {
    fetchMock.mockResolvedValue(body({ kind: 'failed' }));
    const m = mount();
    await settle();
    expect(banner()).toBeNull();
    expect(unknownBanner()).toBeTruthy();
    m.unmount();
  });

  it('disappears on the next refresh after the episode closes', async () => {
    fetchMock.mockResolvedValueOnce(body({ kind: 'ok', value: openEpisode() })).mockResolvedValueOnce(body({ kind: 'ok', value: health({ dark: false, episodeStart: null }) }));
    const m = mount();
    await settle();
    expect(banner()).toBeTruthy();
    await vi.advanceTimersByTimeAsync(DARK_TEAM_BANNER_REFRESH_MS);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(banner()).toBeNull();
    m.unmount();
  });

  it('keeps the per-minute clock outside every live region, and the announced text stable across refreshes (portal#1215 law)', async () => {
    fetchMock.mockResolvedValue(body({ kind: 'ok', value: openEpisode() }));
    const m = mount();
    await tick();
    await vi.advanceTimersByTimeAsync(0); // the read lands; virtual clock has not crossed a frame yet
    // The region mounts with the box, EMPTY (deferFirst): the box mounts unread, when the
    // first answer arrives, so the arrival must be a change inside an already-live region.
    const region = document.querySelector('[data-testid="dark-team-region"]');
    expect(region).toBeTruthy();
    expect(region!.textContent?.trim()).toBe('');
    await settle();
    const clock = banner()!.querySelector('[data-testid="dark-team-clock"]')!;
    // The ticking line (duration, wake ages) has NO live-region ancestor.
    expect(clock.closest('[role="status"], [role="alert"], [aria-live]')).toBeNull();
    const announced = region!.textContent;
    expect(announced).toContain('This team is dark.');
    // Next refresh: the clock ticks 2h 13m -> 2h 14m, but nothing new is announced.
    await vi.advanceTimersByTimeAsync(DARK_TEAM_BANNER_REFRESH_MS);
    expect(banner()!.textContent).toContain('2h 14m');
    expect(document.querySelector('[data-testid="dark-team-region"]')!.textContent).toBe(announced);
    m.unmount();
  });

  it('has no dismiss control while the episode is open (gate reading 3)', async () => {
    fetchMock.mockResolvedValue(body({ kind: 'ok', value: openEpisode() }));
    const m = mount();
    await settle();
    expect(banner()!.querySelector('button, [role="button"], [data-dismiss], [aria-label*="dismiss" i]')).toBeNull();
    m.unmount();
  });

  it('unmount tears the interval down: no further fetch, and a late answer lands nowhere', async () => {
    let release!: (v: unknown) => void;
    fetchMock.mockReturnValue(new Promise((r) => { release = r; }));
    const m = mount();
    await settle();
    m.unmount();
    const calls = fetchMock.mock.calls.length;
    await vi.advanceTimersByTimeAsync(DARK_TEAM_BANNER_REFRESH_MS * 3);
    expect(fetchMock.mock.calls.length).toBe(calls);
    // Real timers from here: the interval is already proven dead, and
    // captureUnhandledRejections' own wait(0) must actually fire.
    vi.useRealTimers();
    const rejections = await captureUnhandledRejections(async () => {
      release(body({ kind: 'ok', value: openEpisode() }));
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(rejections).toEqual([]);
    expect(banner()).toBeNull();
  });
});
