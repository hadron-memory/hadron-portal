/**
 * May this caller see a memory's shares, and may they change them? (#668, @codex P1 on #839; #2824; #2927)
 *
 * Governing rules:
 * - `hrn:node:hadronmemory.com:specs:cor:dmo:060:08` "Who reads shares" (**Proposed**, built in hadron-server#2005): only the memory's owner reads its list of
 *   shares; anyone else gets an empty list rather than a refusal, including a platform or organization admin and anyone
 *   impersonating the owner. The portal renders what the server answers; if that rule changes, the server's field changes with it.
 * - `hrn:node:hadronmemory.com:specs:cor:acl:010:02` (Decided): the platform admin role gives no way into another user's personal memory.
 * - `hrn:node:hadronmemory.com:specs:cor:acl:100:03`: identity-scoped things stay closed under impersonation, even as the owner's own identity.
 *
 * ## READ is the server's answer; EDIT is the principal
 *
 * - **read** (`Memory.shares`): `Memory.canSeeShares` (hadron-server#5840), read as-is. `Memory.shares` is non-null and returns
 *   `[]` on every unauthorized path, so an empty list cannot tell "you may not see this" from "nobody has access"; the field can.
 *   Until it existed the portal derived the answer from the principal id and `data.impersonation` (#2824).
 * - **write** (`createMemoryShare` and friends): `requireMemorySharePrincipal`, which is `memory.userId === ctx.userId`.
 *   See {@link canEditShares}. A read answer is never write access, so no share-change control follows `canSeeShares`; the
 *   add-share form and the row controls use `canEditShares` and, separately, the impersonation flag.
 *
 * It is a DISPLAY gate, never the boundary: the server refuses regardless.
 */

export interface ShareGateMemory {
  /** The memory's principal — `Memory.userId`. Null for an org-owned memory. */
  userId?: string | null;
  /** `Memory.canSeeShares`: the server's answer to "may this caller read the share list?". */
  canSeeShares?: boolean | null;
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
 * May this caller SEE the share list? The server's `Memory.canSeeShares`, nothing derived. A missing or null field is
 * `false`: fail closed rather than tell a non-owner that the memory is shared with nobody.
 */
export function canSeeShares(memory: ShareGateMemory | null | undefined): boolean {
  return memory?.canSeeShares === true;
}

/**
 * May this caller CHANGE the shares? Principal only — a platform admin reading
 * the list is not entitled to edit it (`isMemorySharePrincipal`).
 */
export const canEditShares = isSharePrincipal;
