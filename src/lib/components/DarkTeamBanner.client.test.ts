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

  it('never derives darkness from wake ages: workers older than the window with dark:false show nothing (gate reading 1)', async () => {
    // The server alone decides (hadron-server#4531's teamHealth). If this
    // banner ever recomputed `dark` as oldestWakeAgeSeconds > windowSeconds,
    // this is the case it would get wrong: aged wakes, no open episode.
    fetchMock.mockResolvedValue(
      body({
        kind: 'ok',
        value: health({
          dark: false,
          episodeStart: null,
          windowSeconds: 1800,
          workers: [{ workerId: 'w1', role: 'coordinator', oldestWakeAgeSeconds: 9999 }],
        }),
      }),
    );
    const m = mount();
    await settle();
    expect(banner()).toBeNull();
    expect(unknownBanner()).toBeNull();
    m.unmount();
  });

  it('shows the banner with no clock line when the start is missing or unparsable — never hidden, never a broken card', async () => {
    // The server said dark, so the banner shows; only the line that needs a
    // finite start is omitted. An unparsable start must not hide the signal
    // (the incident this banner exists for) and must not render "NaN".
    for (const episodeStart of [null, 'not-a-date']) {
      fetchMock.mockResolvedValue(
        body({ kind: 'ok', value: health({ dark: true, episodeStart, workers: [{ workerId: 'w1', role: null, oldestWakeAgeSeconds: 45 }] }) }),
      );
      const m = mount();
      await settle();
      const el = banner();
      expect(el).toBeTruthy();
      expect(el!.querySelector('[data-testid="dark-team-clock"]')).toBeNull();
      expect(el!.textContent).not.toContain('NaN');
      expect(el!.querySelector('[data-testid="dark-team-wakes"]')?.textContent).toContain('1 worker');
      expect(unknownBanner()).toBeNull();
      m.unmount();
    }
  });

  it('an unreadable answer body degrades to failed — stale state is never kept', async () => {
    // An error page's JSON, a schema change: anything that is not a known kind.
    fetchMock.mockResolvedValue({ ok: false, json: () => Promise.resolve({ error: 'internal' }) });
    const m = mount();
    await settle();
    expect(banner()).toBeNull();
    expect(unknownBanner()).toBeTruthy();
    m.unmount();
  });

  it('a body that is not JSON at all also degrades to failed (the json() throw arm)', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: () => Promise.reject(new SyntaxError('Unexpected token')) });
    const m = mount();
    await settle();
    expect(banner()).toBeNull();
    expect(unknownBanner()).toBeTruthy();
    m.unmount();
  });

  it('an unreadable answer during an open episode keeps the red banner — the degrade holds, it does not replace', async () => {
    fetchMock
      .mockResolvedValueOnce(body({ kind: 'ok', value: openEpisode() }))
      .mockResolvedValueOnce({ ok: false, json: () => Promise.resolve({ error: 'internal' }) });
    const m = mount();
    await settle();
    expect(banner()).toBeTruthy();
    await vi.advanceTimersByTimeAsync(DARK_TEAM_BANNER_REFRESH_MS);
    expect(banner()).toBeTruthy();
    expect(unknownBanner()).toBeNull();
    m.unmount();
  });

  it('an ok payload that fails shape validation never reaches the layout — it degrades to failed, no crash', async () => {
    // wakeStats would throw on a missing `workers` inside a $derived on the
    // shared App layout, breaking every App page.
    for (const value of [null, { appId: 'app-1', dark: true, episodeStart: null, windowSeconds: 1800 }]) {
      fetchMock.mockResolvedValue(body({ kind: 'ok', value }));
      const m = mount();
      await settle();
      expect(banner()).toBeNull();
      expect(unknownBanner()).toBeTruthy();
      m.unmount();
    }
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

  it('a failed poll never hides an open episode: the red banner holds until an ok or hidden answer', async () => {
    fetchMock.mockResolvedValueOnce(body({ kind: 'ok', value: openEpisode() })).mockResolvedValueOnce(body({ kind: 'failed' }));
    const m = mount();
    await settle();
    expect(banner()).toBeTruthy();
    await vi.advanceTimersByTimeAsync(DARK_TEAM_BANNER_REFRESH_MS);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(banner()).toBeTruthy();
    expect(unknownBanner()).toBeNull();
    m.unmount();
  });

  it('the fetch throwing mid-episode also keeps the banner (the catch arm), and a later ok recovery clears it', async () => {
    fetchMock
      .mockResolvedValueOnce(body({ kind: 'ok', value: openEpisode() }))
      .mockRejectedValueOnce(new Error('network blip'))
      .mockResolvedValueOnce(body({ kind: 'ok', value: health({ dark: false, episodeStart: null }) }));
    const m = mount();
    await settle();
    expect(banner()).toBeTruthy();
    await vi.advanceTimersByTimeAsync(DARK_TEAM_BANNER_REFRESH_MS);
    expect(banner()).toBeTruthy(); // one blipped read is not recovery
    await vi.advanceTimersByTimeAsync(DARK_TEAM_BANNER_REFRESH_MS);
    expect(banner()).toBeNull(); // the episode closed: an ok answer replaces the banner
    expect(unknownBanner()).toBeNull();
    m.unmount();
  });

  it('a failed poll with no open episode still says it could not check — the fix does not swallow the amber notice', async () => {
    fetchMock.mockResolvedValueOnce(body({ kind: 'ok', value: health() })).mockResolvedValueOnce(body({ kind: 'failed' }));
    const m = mount();
    await settle();
    expect(banner()).toBeNull();
    await vi.advanceTimersByTimeAsync(DARK_TEAM_BANNER_REFRESH_MS);
    expect(unknownBanner()).toBeTruthy();
    m.unmount();
  });

  it('a hidden answer still replaces an open episode — a viewer the gate refuses is told nothing', async () => {
    fetchMock.mockResolvedValueOnce(body({ kind: 'ok', value: openEpisode() })).mockResolvedValueOnce(body({ kind: 'hidden' }));
    const m = mount();
    await settle();
    expect(banner()).toBeTruthy();
    await vi.advanceTimersByTimeAsync(DARK_TEAM_BANNER_REFRESH_MS);
    expect(banner()).toBeNull();
    expect(unknownBanner()).toBeNull();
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

  it('encodes the appId in the poll URL: a ref with a slash, space or query chars cannot reshape the path', async () => {
    fetchMock.mockResolvedValue(body({ kind: 'ok', value: health() }));
    const m = mountComponent(DarkTeamBanner, { appId: 'a/b c?x=1#f' });
    await settle();
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/app/apps/a%2Fb%20c%3Fx%3D1%23f/team-health');
    m.unmount();
  });

  it('a late answer from an earlier poll never clobbers a newer one (the seq guard, both arms)', async () => {
    // Poll 1 (the mount read) stays pending; poll 2 lands first with the
    // episode closed. Poll 1's dark answer then arrives LAST and is stale.
    let releaseDark!: (v: unknown) => void;
    fetchMock.mockImplementationOnce(() => new Promise((r) => { releaseDark = r; }));
    const m = mount();
    await settle();
    fetchMock.mockImplementationOnce(() => Promise.resolve(body({ kind: 'ok', value: health({ dark: false, episodeStart: null }) })));
    await vi.advanceTimersByTimeAsync(DARK_TEAM_BANNER_REFRESH_MS);
    expect(banner()).toBeNull();
    releaseDark(body({ kind: 'ok', value: openEpisode() }));
    await settle();
    expect(banner()).toBeNull(); // the stale dark answer was discarded

    // The catch arm: a stale network error lands after a newer ok read.
    let releaseError!: (v: unknown) => void;
    fetchMock.mockImplementationOnce(() => new Promise((_r, rej) => { releaseError = rej; }));
    await vi.advanceTimersByTimeAsync(DARK_TEAM_BANNER_REFRESH_MS); // poll 3, pending
    fetchMock.mockImplementationOnce(() => Promise.resolve(body({ kind: 'ok', value: openEpisode() })));
    await vi.advanceTimersByTimeAsync(DARK_TEAM_BANNER_REFRESH_MS); // poll 4 completes
    expect(banner()).toBeTruthy();
    releaseError(new Error('stale network error'));
    await settle();
    expect(banner()).toBeTruthy(); // the stale failure did not clobber the newer read
    expect(unknownBanner()).toBeNull();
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
    // The ticking lines (duration, wake ages) have NO live-region ancestor.
    expect(clock.closest('[role="status"], [role="alert"], [aria-live]')).toBeNull();
    const wakes = banner()!.querySelector('[data-testid="dark-team-wakes"]')!;
    expect(wakes.closest('[role="status"], [role="alert"], [aria-live]')).toBeNull();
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
