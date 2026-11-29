import { describe, expect, it } from 'vitest';
import { fmtDuration, isTeamHealth, wakeStats } from './present';

describe('fmtDuration (portal#2322: how long the episode has lasted, display formatting only)', () => {
  it('renders seconds under a minute', () => {
    expect(fmtDuration(0)).toBe('0s');
    expect(fmtDuration(45)).toBe('45s');
  });

  it('renders minutes with seconds, hours with minutes, days with hours', () => {
    expect(fmtDuration(125)).toBe('2m 5s');
    expect(fmtDuration(3600)).toBe('1h');
    expect(fmtDuration(8010)).toBe('2h 13m');
    expect(fmtDuration(3 * 86_400 + 7_200)).toBe('3d 2h');
  });

  it('never renders a negative span (a clock skew backwards clamps to zero)', () => {
    expect(fmtDuration(-5)).toBe('0s');
  });
});

describe('wakeStats (counts and ages only, from the server\'s answer)', () => {
  it('counts the workers with a due unacknowledged wake and keeps the oldest age', () => {
    expect(wakeStats([{ oldestWakeAgeSeconds: 30 }, { oldestWakeAgeSeconds: null }, { oldestWakeAgeSeconds: 900 }])).toEqual({
      count: 2,
      oldestSeconds: 900,
    });
  });

  it('answers none when every worker is quiet', () => {
    expect(wakeStats([{ oldestWakeAgeSeconds: null }, { oldestWakeAgeSeconds: null }])).toEqual({ count: 0, oldestSeconds: null });
    expect(wakeStats([])).toEqual({ count: 0, oldestSeconds: null });
  });
});

describe('isTeamHealth (refuse a malformed payload before it reaches the layout)', () => {
  const ok = (over: Record<string, unknown> = {}) => ({
    appId: 'app-1',
    dark: false,
    episodeStart: null,
    windowSeconds: 1800,
    workers: [{ workerId: 'w1', role: null, oldestWakeAgeSeconds: null }],
    ...over,
  });

  it('accepts the contract shape, including null roles, ages and start', () => {
    expect(isTeamHealth(ok())).toBe(true);
    expect(isTeamHealth(ok({ dark: true, episodeStart: '2026-11-29T07:00:00Z', workers: [{ workerId: 'w1', role: 'coordinator', oldestWakeAgeSeconds: 900 }] }))).toBe(true);
  });

  it('validates only what the banner derives: dark, episodeStart, workers — a dropped appId or windowSeconds never ambers a read', () => {
    const { appId: _a, windowSeconds: _w, ...lean } = ok();
    expect(isTeamHealth(lean)).toBe(true);
    expect(isTeamHealth(ok({ appId: 7, windowSeconds: '1800' }))).toBe(true);
  });

  it('refuses what wakeStats would throw on, or the template would misrender', () => {
    for (const v of [
      null,
      'dark',
      {},
      ok({ dark: 'yes' }),
      ok({ episodeStart: 5 }),
      ok({ workers: undefined }),
      ok({ workers: [{}] }),
      ok({ workers: [{ workerId: 7, role: null, oldestWakeAgeSeconds: null }] }),
    ]) {
      expect(isTeamHealth(v)).toBe(false);
    }
  });
});
