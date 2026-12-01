import type { GraphQLClient } from 'graphql-request';
import { extractGqlErrorCode } from '$lib/server/gqlError';
import { ORG_VIEWER_ROLE_QUERY } from '$lib/server/queries';

/**
 * portal#2842 — whether an org list should offer Delete to this viewer.
 *
 * Mirrors the server's delete gates for an org-owned row (hadron-server, read at
 * 8b9cac6e20):
 *   - Memory: `deleteMemory` → `requireOrgAction(ctx, orgId, 'memory.delete')`
 *     (resolvers.mutation.memory.ts), whose default bundle gives `memory.delete` to the org
 *     roles ADMIN and OWNER (`@hadron-memory/access-control` grants.js) and passes a platform
 *     ADMIN/OWNER (`ctx.roles`).
 *   - App: `deleteApp` → `requireOwnerOrOrgRole(ctx, app, 'ADMIN')`
 *     (resolvers.mutation.app.ts): an org ADMIN/OWNER or a platform admin.
 * A CONTRIBUTOR or READER is refused by both.
 *
 * Not mirrored: a per-user `memory.delete` PrincipalGrant, which lets a lower role delete
 * memories. No read exposes another viewer's own grants to the portal, so such a viewer
 * does not see Delete here. Presentation only: the server stays the gate.
 */
export type OrgDeleteGate = boolean | null;

/** `null` is "could not tell" (no role read, or a role this build does not know): it never hides the control. */
export function orgDeleteGate(role: string | null | undefined, platformAdmin: boolean): OrgDeleteGate {
  if (platformAdmin) return true;
  if (role === 'ADMIN' || role === 'OWNER') return true;
  if (role === 'CONTRIBUTOR' || role === 'READER') return false;
  return null;
}

type GateLocals = {
  user?: { id: string; roles?: string[] } | null;
  impersonation?: unknown;
};

/**
 * Reads the viewer's own org role and applies {@link orgDeleteGate}. Never throws: a failed
 * read is `null`, not a refusal, so a manager's Delete does not vanish on a transient error.
 * An impersonated session carries no platform bypass (the server drops `roles` for it).
 */
export async function loadOrgDeleteGate(client: GraphQLClient, orgRef: string, locals: GateLocals): Promise<OrgDeleteGate> {
  const userId = locals.user?.id ?? null;
  const platformAdmin =
    !locals.impersonation && (locals.user?.roles ?? []).some((r) => r === 'ADMIN' || r === 'OWNER');
  if (userId === null) return null;
  try {
    const data = await client.request<{ organization: { members: Array<{ role: string | null; user: { id: string } }> | null } | null }>(
      ORG_VIEWER_ROLE_QUERY,
      { ref: orgRef },
    );
    const own = data.organization?.members?.find((m) => m.user.id === userId);
    return orgDeleteGate(own?.role ?? null, platformAdmin);
  } catch (e) {
    console.warn(`[org-delete-gate] role read for ${orgRef} failed (${extractGqlErrorCode(e) ?? 'transport'})`);
    return orgDeleteGate(null, platformAdmin);
  }
}
