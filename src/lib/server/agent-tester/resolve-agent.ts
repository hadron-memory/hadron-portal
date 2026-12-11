import { fetchAllItems } from '$lib/server/paginate';
import { MY_AGENTS_QUERY, ORG_LISTED_AGENTS_QUERY, SELF_CAN_MANAGE_QUERY, TESTER_AGENT_QUERY } from '$lib/server/queries';
import { extractGqlErrorCode } from '$lib/server/gqlError';
import type { Agent, Organization } from '$lib/types';
import type { gqlClient } from '$lib/server/api';

type TesterAgent = Pick<Agent, 'id' | 'name' | 'urn' | 'organizationId' | 'systemMemoryId'>;

/**
 * May the caller manage this Agent, by the server's own `effectiveAccess`?
 * Unlike `selfCanManage` (which turns a failed read into "unknown" so a form
 * can still be offered), a failed read here THROWS: the Tester must never admit
 * on an unknown, and an outage must not read as a 404 either.
 */
async function canManageStrict(client: ReturnType<typeof gqlClient>, userId: string, agentUrn: string): Promise<boolean> {
  const r = await client.request<{ effectiveAccess: { canManage: boolean } | null }>(SELF_CAN_MANAGE_QUERY, { user: userId, resource: agentUrn });
  return r.effectiveAccess?.canManage === true;
}

/**
 * The ONE gate every Tester surface goes through (portal#2099).
 *
 * Resolve an agent the caller may use: only one the caller can MANAGE
 * (portal#2083), since after hadron-server#4095 `startChat` refuses a
 * non-manager. The Tester starts its chats under an App the person chooses
 * (portal#2683): after hadron-server#5394 a start names its App with `appRef` and
 * the server never searches for one, so the old manager start with no App is gone. The
 * organization's agents list preserves its original member/admin scope; ownedByMe adds
 * only the caller's own user-owned agents, including when the caller is a
 * platform admin. Public find-one reads are deliberately outside this tester
 * access path.
 *
 * A non-manager, or no user, is a miss (the surface's own not-found). A failed
 * lookup or manage read THROWS, so an outage never becomes a 404 or an
 * admission. The API handlers let that error propagate; the Tester page load
 * catches it and answers one fixed 500. The server stays authoritative on
 * every start.
 */
export async function requireTesterAgent(
  client: ReturnType<typeof gqlClient>,
  userId: string | null | undefined,
  agentId: string,
): Promise<{ agent: TesterAgent; org: Pick<Organization, 'id' | 'name'> | null } | null> {
  // No user is a miss, decided before any lookup: nothing to ask the server about.
  if (!userId) return null;
  const found = await findVisibleAgent(client, agentId);
  if (!found) return null;
  return (await canManageStrict(client, userId, found.agent.urn)) ? found : null;
}

/**
 * The Tester's org-Agent reach, as a pure predicate over a list of organizations
 * with their `agents` (a PERSONAL Agent appears only to its creator). It is the
 * predicate under `findListedAgent`, which hands it the one organization.
 */
export function findOrgListedAgent(
  orgs: Array<Pick<Organization, 'id' | 'name'> & { agents?: TesterAgent[] | Agent[] }>,
  agentId: string,
): { agent: TesterAgent; org: Pick<Organization, 'id' | 'name'> } | null {
  for (const org of orgs) {
    const agent = (org.agents ?? []).find((a) => a.id === agentId);
    if (agent) return { agent, org };
  }
  return null;
}

/**
 * portal#3063: is this Agent in the Agents list the caller sees for its own
 * organization? ONE read of that one organization, not the caller's whole
 * organization list. The Agent page's Tester link (`testerLinkEligibility`)
 * and the Tester's lookup (`findVisibleAgent`) both call this, so the link and
 * the Tester cannot drift apart (portal#2187).
 *
 * `organization(ref:)` answers a caller who is neither a member nor a platform
 * admin with a typed FORBIDDEN (hrn:node:hadronmemory.com:specs:cor:api:120:01); for this question that is
 * "not listed", the same as the old list, which simply lacked that
 * organization. Any other failure THROWS: nothing downstream may treat an
 * outage as "not listed". An Agent with no organization is never listed.
 */
export async function findListedAgent(
  client: ReturnType<typeof gqlClient>,
  agent: { id: string; organizationId: string | null },
): Promise<{ agent: TesterAgent; org: Pick<Organization, 'id' | 'name'> } | null> {
  if (!agent.organizationId) return null;
  let res: { organization: (Pick<Organization, 'id' | 'name'> & { agents?: TesterAgent[] }) | null };
  try {
    res = await client.request(ORG_LISTED_AGENTS_QUERY, { ref: agent.organizationId });
  } catch (e) {
    if (extractGqlErrorCode(e) === 'FORBIDDEN') return null;
    throw e;
  }
  return res.organization ? findOrgListedAgent([res.organization], agent.id) : null;
}

async function findVisibleAgent(
  client: ReturnType<typeof gqlClient>,
  agentId: string,
): Promise<{ agent: TesterAgent; org: Pick<Organization, 'id' | 'name'> | null } | null> {
  // Find-one first: it names the Agent's organization, so only that one is read.
  // An Agent the caller cannot read at all is a miss (it cannot be in either list).
  const { agent: found } = await client.request<{ agent: TesterAgent | null }>(TESTER_AGENT_QUERY, { ref: agentId });
  if (!found) return null;
  const inOrg = await findListedAgent(client, found);
  if (inOrg) return inOrg;

  const owned = await fetchAllItems<TesterAgent>(client, MY_AGENTS_QUERY, 'agents');
  const agent = owned.find((a) => a.id === agentId);
  return agent ? { agent, org: null } : null;
}
