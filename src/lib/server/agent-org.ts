import type { gqlClient } from '$lib/server/api';
import { AGENT_PAGE_ORG_QUERY } from '$lib/server/queries';
import { extractGqlErrorCode } from '$lib/server/gqlError';
import type { OrgMember } from '$lib/ai-config-manage';

/** What the Agent page's chrome reads of the Agent's organization (portal#3063). */
export type AgentOrg = { id: string; name: string; members: Array<OrgMember & { id: string }> };

/**
 * portal#3063: the Agent's ONE organization, for the page's chrome.
 *
 * A caller who is neither a member nor a platform admin gets a typed FORBIDDEN
 * from `organization(ref:)`, not null (hrn:node:hadronmemory.com:specs:cor:api:120:01), so FORBIDDEN and null
 * alike mean "no organization chrome": the page still renders, as it does for
 * a public Agent of a foreign organization (#1339). Any other failure throws
 * and fails the load as before. This never falls back to a wider read of the
 * organization (hrn:node:hadronmemory.com:specs:cor:acl:080:02).
 */
export async function loadAgentOrg(client: ReturnType<typeof gqlClient>, organizationId: string): Promise<AgentOrg | null> {
  try {
    const r = await client.request<{ organization: AgentOrg | null }>(AGENT_PAGE_ORG_QUERY, { ref: organizationId });
    return r.organization;
  } catch (e) {
    if (extractGqlErrorCode(e) === 'FORBIDDEN') return null;
    throw e;
  }
}
