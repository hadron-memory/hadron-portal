/**
 * #668 / @codex P1 on #839 — the share-management display gate.
 *
 * The case that matters is the one that used to render a lie: a caller who is
 * NOT the principal gets `shares: []` from the server (non-null field,
 * unauthorized paths return an empty array), which the page would otherwise
 * show as "not shared with anyone yet" plus a grant form.
 */
import { describe, expect, it } from 'vitest';
import { canEditShares, canSeeShares, isSharePrincipal } from './can-manage-shares';

const principal = { userId: 'owner-1' };

describe('canSeeShares (read) — the server field, nothing derived (#2927)', () => {
  it('is true only when the server says so', () => {
    expect(canSeeShares({ canSeeShares: true })).toBe(true);
    expect(canSeeShares({ canSeeShares: false })).toBe(false);
  });

  it('follows the field, not the principal id: the principal with the field false is refused', () => {
    expect(canSeeShares({ ...principal, canSeeShares: false })).toBe(false);
  });

  it('follows the field, not the principal id: a non-principal with the field true is admitted', () => {
    expect(canSeeShares({ userId: 'someone-else', canSeeShares: true })).toBe(true);
  });

  it('fails closed on a missing or null field, and on no memory at all', () => {
    expect(canSeeShares({ ...principal })).toBe(false);
    expect(canSeeShares({ ...principal, canSeeShares: null })).toBe(false);
    expect(canSeeShares(null)).toBe(false);
    expect(canSeeShares(undefined)).toBe(false);
  });

  it('accepts only a literal true', () => {
    expect(canSeeShares({ canSeeShares: 'true' as never })).toBe(false);
    expect(canSeeShares({ canSeeShares: 1 as never })).toBe(false);
  });
});

describe('canEditShares (write) — principal only', () => {
  // @copilot on #839: every share MUTATION goes through
  // `requireMemorySharePrincipal` → `memory.userId === ctx.userId`, with NO
  // platform-admin bypass. Read and write are different gates, and conflating
  // them offered an admin controls whose every submission is FORBIDDEN.
  it('lets the principal edit', () => {
    expect(canEditShares(principal, { id: 'owner-1' })).toBe(true);
  });

  it('refuses a platform admin, who may not change the list (#2824)', () => {
    const admin = { id: 'x', roles: ['ADMIN'] };
    expect(canEditShares(principal, admin)).toBe(false);
  });

  it('refuses everyone else', () => {
    expect(canEditShares(principal, { id: 'someone-else' })).toBe(false);
    expect(canEditShares(principal, null)).toBe(false);
    expect(canEditShares({ userId: null }, { id: null })).toBe(false);
  });

  it('never reads canSeeShares: a read answer is not write access (#2927)', () => {
    expect(canEditShares({ userId: 'owner-1', canSeeShares: false }, { id: 'owner-1' })).toBe(true);
    expect(canEditShares({ userId: 'owner-1', canSeeShares: true }, { id: 'someone-else' })).toBe(false);
  });

  it('is the same predicate as isSharePrincipal, by construction', () => {
    expect(canEditShares).toBe(isSharePrincipal);
  });
});
