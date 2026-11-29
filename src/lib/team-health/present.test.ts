import { describe, expect, it } from 'vitest';
import { fmtDuration, wakeStats } from './present';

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
