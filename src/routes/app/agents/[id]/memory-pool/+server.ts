import { json } from '@sveltejs/kit';
import { gqlClient } from '$lib/server/api';
import { extractGqlErrorCode } from '$lib/server/gqlError';
import { AGENT_MEMORY_POOL_AGENT_QUERY, AGENT_MEMORY_POOL_QUERY } from '$lib/server/queries';
import type { RequestHandler } from './$types';

type PoolMemory = { id: string; urn: string; name: string; visibility?: string | null; class?: string };
type PoolOrg = { name: string; memories: PoolMemory[]; subscriptions: Array<{ memory: PoolMemory }> };

// Only these fields reach the browser, whatever the read returned.
const picked = ({ id, urn, name, visibility, class: memoryClass }: PoolMemory): PoolMemory =>
  ({ id, urn, name, visibility, class: memoryClass });

// A FORBIDDEN on `organization` itself refuses the caller the organization. One from a field under it does not.
function refusesTheOrganization(e: unknown): boolean {
  const path = (e as { response?: { errors?: Array<{ path?: unknown[] }> } })?.response?.errors?.[0]?.path;
  return extractGqlErrorCode(e) === 'FORBIDDEN' && path?.length === 1 && path[0] === 'organization';
}

async function readPool(token: string, agentId: string): Promise<PoolOrg | null> {
  const client = gqlClient(token);
  const { agent } = await client.request<{ agent: { organizationId: string | null } | null }>(AGENT_MEMORY_POOL_AGENT_QUERY, { ref: agentId });
  if (!agent?.organizationId) return null;
  try {
    const { organization } = await client.request<{ organization: PoolOrg | null }>(AGENT_MEMORY_POOL_QUERY, { ref: agent.organizationId });
    return organization;
  } catch (e) {
    // A caller outside the Agent's organization is refused it: nothing to offer, and no wider read instead.
    if (refusesTheOrganization(e)) return null;
    throw e;
  }
}

// portal#3063: the memories the Agent page's "Add memory" picker offers, read
// when the Memories tab opens instead of on every visit to the page.
//
// portal#3066: they are the Agent's own organization's memories plus the ones it
// subscribed to, for every caller, platform admins included. The organization
// comes from the Agent on the server, never from the request. This narrows what
// the portal OFFERS; the server's `addMemoryToAgent` decides what attaches.
export const GET: RequestHandler = async ({ locals, params }) => {
  if (!locals.token) {
    return json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const org = await readPool(locals.token, params.id);
    const orgs = org
      ? [{ name: org.name, memories: org.memories.map(picked), subscriptions: org.subscriptions.map((s) => ({ memory: picked(s.memory) })) }]
      : [];
    return json({ orgs }, { headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    console.error('[agents/memory-pool] read failed:', e);
    return json({ error: 'Failed to load memories' }, { status: 502, headers: { 'cache-control': 'no-store' } });
  }
};
