/**
 * #2927 — both callers of `canSeeShares` read `Memory.canSeeShares`, so both queries that feed them must select it.
 * A query that forgets the field fails closed (the Sharing tab silently disappears), which no render test sees.
 */
import { describe, expect, it } from 'vitest';
import { MEMORY_BY_ID_QUERY, MEMORY_SHARES_QUERY } from './queries';

describe('#2927 the queries feeding the share gate select canSeeShares', () => {
  it('the memory layout query (the Sharing tab)', () => {
    expect(MEMORY_BY_ID_QUERY).toMatch(/\bcanSeeShares\b/);
  });

  it('the Sharing page query (the list)', () => {
    expect(MEMORY_SHARES_QUERY).toMatch(/\bcanSeeShares\b/);
  });
});
