/**
 * May this caller see and manage a memory's shares? (#668, @codex P1 on #839; #2824)
 *
 * Governing rules:
 * - `hrn:node:hadronmemory.com:specs:cor:dmo:060:08` "Who reads shares" (**Proposed**, built in hadron-server#2005): only the memory's owner reads its list of
 *   shares; anyone else gets an empty list rather than a refusal, including a platform or organization admin and anyone
 *   impersonating the owner. The portal follows what the server already answers; if that rule changes, this gate re-gates.
 * - `hrn:node:hadronmemory.com:specs:cor:acl:010:02` (Decided): the platform admin role gives no way into another user's personal memory.
 * - `hrn:node:hadronmemory.com:specs:cor:acl:100:03`: identity-scoped things stay closed under impersonation, even as the owner's own identity.
 *
 * ## Why the portal derives this at all
 *
 * Normally it should not: the server owns authorization and the portal renders its answer. But `Memory.shares` gives no
 * answer to render:
 *
 *     shares: [MemoryShare!]!
 *
 * It is **non-null**, and hadron-server's resolver (`resolvers.types.ts`, `Memory.shares`) returns **`[]`** on every
 * unauthorized path, not null and not an error. So "you may not see this" and "nobody has access" arrive as the identical
 * value, and a page that renders the empty list tells a non-owner the memory is shared with nobody. That is a false
 * statement about someone else's memory, not a missing feature.
 *
 * Nothing on the wire distinguishes the two, so the gate is computed from facts that ARE on the entity and the session.
 *
 * ## READ and EDIT are the same principal now (#2824)
 *
 * Before hadron-server#1647 the read gate also admitted a platform ADMIN/OWNER, and this file modelled that. The server's
 * read gate is now the strict owner (`isStrictOwner`: the principal, and not while impersonating), so a platform admin who is
 * not the owner is refused exactly like any other stranger, and the owner impersonated by an admin is refused too.
 *
 * - **read** (`Memory.shares`): the principal, and not while impersonating. See {@link canSeeShares}.
 * - **write** (`createMemoryShare` and friends): `requireMemorySharePrincipal`, which is `memory.userId === ctx.userId`.
 *   See {@link canEditShares}. The add-share form lives inside the read branch, so it hides under impersonation with it.
 *
 * The org-admin read branch is deliberately not modelled here: shares exist only on personal-class memories, which are
 * user-owned, and the read resolver short-circuits `if (!orgId) return []` before reaching it.
 *
 * ## It is a DISPLAY gate, never the boundary
 *
 * The server refuses regardless. This exists so the portal does not make a claim it cannot support, and it is deliberately
 * the ONE place the predicate lives, because the tab and the page body both need it and two copies drifting is how one of
 * them starts lying again.
 *
 * The real fix is server-side: a derived `Memory.canSeeShares`, as `Memory.shareable` (#766) was added so clients could gate
 * the share action. Not filed yet; until it exists, this is the honest approximation and says so.
 */

export interface ShareGateMemory {
  /** The memory's principal — `Memory.userId`. Null for an org-owned memory. */
  userId?: string | null;
}

export interface ShareGateUser {
  id?: string | null;
  /** Platform roles. No role reads another user's shares (hrn:node:hadronmemory.com:specs:cor:dmo:060:08); kept because the other gates read it. */
  roles?: string[] | null;
}

/**
 * Is this caller the memory's PRINCIPAL — the only identity the server lets
 * create, re-role or revoke a share?
 */
export function isSharePrincipal(
  memory: ShareGateMemory | null | undefined,
  user: ShareGateUser | null | undefined,
): boolean {
  if (!memory || !user?.id) return false;
  // The `!= null` is defence in depth, NOT the thing that stops a
  // null-matches-null grant — the `!user?.id` guard above already does that,
  // proven by mutating this line away and watching every test stay green.
  return memory.userId != null && memory.userId === user.id;
}

/**
 * May this caller SEE the share list? The principal, and not while an admin is impersonating (`data.impersonation != null`
 * in the layout). A platform ADMIN/OWNER who is not the principal does not pass: the server answers them `[]`.
 * `impersonating` is required on purpose: a default of `false` would fail OPEN for a caller that omits it.
 */
export function canSeeShares(
  memory: ShareGateMemory | null | undefined,
  user: ShareGateUser | null | undefined,
  impersonating: boolean,
): boolean {
  if (impersonating) return false;
  return isSharePrincipal(memory, user);
}

/**
 * May this caller CHANGE the shares? Principal only — a platform admin reading
 * the list is not entitled to edit it (`isMemorySharePrincipal`).
 */
export const canEditShares = isSharePrincipal;
