import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GraphQLClient } from 'graphql-request';
import { MY_AGENTS_QUERY, ORG_LISTED_AGENTS_QUERY, SELF_CAN_MANAGE_QUERY, TESTER_AGENT_QUERY, ORGANIZATIONS_QUERY } from '$lib/server/queries';
import { testerLinkEligibility, TESTER_OWNED_AGENT_IDS_QUERY } from './link-eligibility';
import { requireTesterAgent } from './resolve-agent';

/**
 * portal#3063: the Agent page's Tester link and the Tester itself answer "may
 * this caller reach this Agent" from ONE shared read of the Agent's own
 * organization (`findListedAgent`). Pinned here as agreement: for every case the
 * link shows exactly when the Tester admits, and neither reads the caller's
 * whole list of organizations (portal#2187 is the property under test).
 */
const USER = 'viewer';
const AGENT = { id: 'target', urn: 'hrn:agent:test:target', name: 'T', organizationId: 'org-a', systemMemoryId: 'sys' };
const gqlError = (code: string) => Object.assign(new Error('INJECTED-SECRET'), { response: { errors: [{ message: 'x', extensions: { code } }], status: 200 } });

type World = {
  /** What agent(ref:) finds; null when the caller cannot read it at all. */
  found: typeof AGENT | { id: string; urn: string; name: string; organizationId: null; systemMemoryId: string } | null;
  /** The agents the Agent's organization lists for this caller; 'forbidden' for a non-member. */
  orgAgents: string[] | 'forbidden';
  /** The caller's own user-owned agents. */
  owned: string[];
};

const request = vi.fn();
const client = { request } as unknown as GraphQLClient;
beforeEach(() => { request.mockReset(); });

function serve(world: World) {
  request.mockImplementation(async (query: string) => {
    if (query === SELF_CAN_MANAGE_QUERY) return { effectiveAccess: { canManage: true } };
    if (query === TESTER_AGENT_QUERY) return { agent: world.found };
    if (query === ORG_LISTED_AGENTS_QUERY) {
      if (world.orgAgents === 'forbidden') throw gqlError('FORBIDDEN');
      return { organization: { id: 'org-a', name: 'Org', agents: world.orgAgents.map((id) => ({ ...AGENT, id })) } };
    }
    if (query === TESTER_OWNED_AGENT_IDS_QUERY || query === MY_AGENTS_QUERY) {
      return { agents: { items: world.owned.map((id) => ({ ...AGENT, id, organizationId: null })), total: world.owned.length } };
    }
    throw new Error(`Unexpected query: ${query.slice(0, 40)}`);
  });
}

const personalAgent = { id: 'target', urn: 'hrn:agent:test:target', name: 'T', organizationId: null, systemMemoryId: 'sys' } as const;

const cases: Array<[string, World, boolean]> = [
  ['listed in its organization', { found: AGENT, orgAgents: ['target'], owned: [] }, true],
  ['an organization that lists other agents only (a PERSONAL agent of someone else)', { found: AGENT, orgAgents: ['other'], owned: [] }, false],
  ['a foreign organization (FORBIDDEN) and not owned', { found: AGENT, orgAgents: 'forbidden', owned: [] }, false],
  ['a PERSONAL agent seen only by its creator: unlisted, but owned', { found: AGENT, orgAgents: ['other'], owned: ['target'] }, true],
  ['a user-owned agent the caller owns', { found: personalAgent, orgAgents: [], owned: ['target'] }, true],
  ['a user-owned agent the caller does not own', { found: personalAgent, orgAgents: [], owned: ['x'] }, false],
  ['an agent the caller cannot read at all', { found: null, orgAgents: [], owned: [] }, false],
];

describe('the Tester link and the Tester agree (portal#3063, #2187)', () => {
  it.each(cases)('%s', async (_name, world, admitted) => {
    serve(world);
    const tester = await requireTesterAgent(client, USER, 'target');
    expect(tester !== null).toBe(admitted);
    // The page already holds the agent from agent(ref:); an unreadable agent never reaches the link (the page 404s).
    if (world.found) {
      expect(await testerLinkEligibility(client, world.found, true)).toBe(admitted);
    }
    const documents = request.mock.calls.map(([q]) => q);
    expect(documents).not.toContain(ORGANIZATIONS_QUERY);
  });

  it('both callers use one read of the organization, with the same document and ref', async () => {
    serve({ found: AGENT, orgAgents: ['target'], owned: [] });
    await requireTesterAgent(client, USER, 'target');
    await testerLinkEligibility(client, AGENT, true);
    const orgReads = request.mock.calls.filter(([q]) => q === ORG_LISTED_AGENTS_QUERY);
    expect(orgReads).toEqual([[ORG_LISTED_AGENTS_QUERY, { ref: 'org-a' }], [ORG_LISTED_AGENTS_QUERY, { ref: 'org-a' }]]);
  });

  it('an organization read that fails for any reason but FORBIDDEN fails the Tester and the link, never admits', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    serve({ found: AGENT, orgAgents: ['target'], owned: ['target'] });
    request.mockImplementation(async (query: string) => {
      if (query === TESTER_AGENT_QUERY) return { agent: AGENT };
      if (query === ORG_LISTED_AGENTS_QUERY) throw gqlError('INTERNAL_SERVER_ERROR');
      if (query === SELF_CAN_MANAGE_QUERY) return { effectiveAccess: { canManage: true } };
      return { agents: { items: [{ ...AGENT }], total: 1 } };
    });
    await expect(requireTesterAgent(client, USER, 'target')).rejects.toBeDefined();
    expect(await testerLinkEligibility(client, AGENT, true)).toBeNull();
  });
});
