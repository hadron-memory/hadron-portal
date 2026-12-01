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

describe('canSeeShares (read)', () => {
  it('lets the principal manage their own memory', () => {
    expect(canSeeShares(principal, { id: 'owner-1' }, false)).toBe(true);
  });

  it('refuses a different signed-in user — the grantee/org-member case', () => {
    // This is the #839 P1: before the gate, this caller saw an empty list
    // rendered as "not shared with anyone yet" and was offered a Share button.
    expect(canSeeShares(principal, { id: 'someone-else' }, false)).toBe(false);
  });

  it('refuses a platform ADMIN or OWNER who is not the principal (#2824)', () => {
    // hrn:node:hadronmemory.com:specs:cor:dmo:060:08: only the owner reads the share list; the server answers `[]` to a platform admin, so the
    // page must not read that `[]` as "not shared with anyone yet".
    expect(canSeeShares(principal, { id: 'x', roles: ['ADMIN'] }, false)).toBe(false);
    expect(canSeeShares(principal, { id: 'x', roles: ['OWNER'] }, false)).toBe(false);
  });

  it('still lets the principal through when they also hold a platform role', () => {
    expect(canSeeShares(principal, { id: 'owner-1', roles: ['ADMIN'] }, false)).toBe(true);
    expect(canSeeShares(principal, { id: 'owner-1', roles: ['OWNER'] }, false)).toBe(true);
  });

  it('refuses the principal while the session is impersonating (#2824)', () => {
    // hrn:node:hadronmemory.com:specs:cor:acl:100:03: identity-scoped reads stay closed under impersonation, even as the owner's own identity.
    expect(canSeeShares(principal, { id: 'owner-1' }, true)).toBe(false);
    expect(canSeeShares(principal, { id: 'owner-1' }, false)).toBe(true);
  });

  it('refuses an impersonated owner who also holds a platform ADMIN role (#2899)', () => {
    // Impersonation closes the read whatever roles the session carries: the admin role gives no way back in.
    expect(canSeeShares(principal, { id: 'owner-1', roles: ['ADMIN'] }, true)).toBe(false);
    expect(canSeeShares(principal, { id: 'owner-1', roles: ['OWNER'] }, true)).toBe(false);
  });

  it('requires the impersonating argument: a default of false would fail open (#2899)', () => {
    // Type-level pin: `svelte-check` goes red if the default returns, because this directive is then unused.
    // @ts-expect-error the third argument is required
    canSeeShares(principal, { id: 'owner-1' });
  });

  it('does not treat an ordinary role as platform admin', () => {
    expect(canSeeShares(principal, { id: 'x', roles: ['USER', 'MEMBER'] }, false)).toBe(false);
  });

  it('refuses when there is no signed-in user', () => {
    expect(canSeeShares(principal, null, false)).toBe(false);
    expect(canSeeShares(principal, { id: null }, false)).toBe(false);
    expect(canSeeShares(principal, {}, false)).toBe(false);
  });

  it('never matches two NULLS into ownership', () => {
    // An org-owned memory has `userId: null`. A caller with no id must not
    // satisfy `memory.userId === user.id` by both being nullish.
    //
    // Note what actually enforces this: the `!user?.id` early return, not the
    // `!= null` in the comparison. Mutating that `!= null` away leaves these
    // assertions green, so this test documents the BEHAVIOUR and does not
    // prove that particular clause is load-bearing — it is not.
    expect(canSeeShares({ userId: null }, { id: null }, false)).toBe(false);
    expect(canSeeShares({ userId: null }, { id: undefined }, false)).toBe(false);
    expect(canSeeShares({}, {}, false)).toBe(false);
  });

  it('refuses on an org-owned memory for a non-admin, even a signed-in one', () => {
    expect(canSeeShares({ userId: null }, { id: 'u-1' }, false)).toBe(false);
  });

  it('refuses a missing memory, platform admin included', () => {
    // No memory means nothing to manage. The admin branch must not run ahead
    // of that check and hand back `true` for an entity that is not there —
    // which is what an earlier draft of this test wrongly asserted.
    expect(canSeeShares(null, { id: 'owner-1' }, false)).toBe(false);
    expect(canSeeShares(undefined, { id: 'owner-1', roles: ['ADMIN'] }, false)).toBe(false);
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

  it('refuses a platform admin, who may neither see nor change the list (#2824)', () => {
    const admin = { id: 'x', roles: ['ADMIN'] };
    expect(canSeeShares(principal, admin, false)).toBe(false);
    expect(canEditShares(principal, admin)).toBe(false);
  });

  it('refuses everyone else', () => {
    expect(canEditShares(principal, { id: 'someone-else' })).toBe(false);
    expect(canEditShares(principal, null)).toBe(false);
    expect(canEditShares({ userId: null }, { id: null })).toBe(false);
  });

  it('is the same predicate as isSharePrincipal, by construction', () => {
    expect(canEditShares).toBe(isSharePrincipal);
  });
});
