import { describe, expect, it } from 'vitest';
import { resolveTabIntent } from './tab-intent';
import { readGroupsFor } from './first-screen';

describe('Activity tab addresses (portal#1949)', () => {
  it('?tab=events and ?tab=usage are the two views, each reading only its own data', () => {
    for (const [tab, group] of [['events', 'activity'], ['usage', 'activityUsage']] as const) {
      expect(resolveTabIntent(new URLSearchParams({ tab })).initialTab).toBe(tab);
      expect([...readGroupsFor(tab, { frame: true })]).toEqual([group]);
    }
  });
});
