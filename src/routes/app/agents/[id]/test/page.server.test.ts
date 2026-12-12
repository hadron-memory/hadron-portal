/**
 * Spec 019 T005 — /app/agents/[id]/test loader tests.
 *
 * Mirrors the spec-018 loader-test pattern (mock $lib/server/api,
 * import load dynamically, assert on returned data or thrown
 * SvelteKit response). The loader resolves the agent through the
 * organization-agent and ownedByMe paths, including their concealment
 * behavior for agents outside the caller's scope.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ClientError } from 'graphql-request';
import { AGENT_APPS_QUERY, AGENT_OWNED_APPS_QUERY, FIXTURE_NODES_QUERY, AI_CONFIG_READINESS_QUERY, MY_AGENTS_QUERY, ORG_LISTED_AGENTS_QUERY, RESOLVE_AI_CONFIG_QUERY, TESTER_AGENT_QUERY } from '$lib/server/queries';
import { asTesterManager } from '$lib/test/tester-manage';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({
  gqlClient: () => ({ request: (q: string, v?: unknown) => asTesterManager(mockRequest)(q, v) }),
}));

beforeEach(() => {
  mockRequest.mockReset();
});

async function importLoad() {
  const mod = await import('./+page.server');
  return mod.load;
}

function ev(opts: { agentId?: string; token?: string | null; isConsumerMode?: boolean } = {}) {
  return {
    params: { id: opts.agentId ?? 'agent-id-123' },
    locals: { token: opts.token === undefined ? 'test-token' : opts.token, user: { id: 'u1' } },
    parent: async () => ({ isConsumerMode: opts.isConsumerMode ?? false }),
    url: new URL('http://test/app/agents/' + (opts.agentId ?? 'agent-id-123') + '/test'),
  } as Parameters<Awaited<ReturnType<typeof importLoad>>>[0];
}

/**
 * A GraphQL error as graphql-request raises it: HTTP 200, `data: null`, and the
 * server's `errors[]`. `code` is what hadron-server's formatError puts on the
 * wire — the typed class name for NoAiConfigAvailableError, and
 * INTERNAL_SERVER_ERROR for the untyped `Error('Forbidden')`.
 */
function gqlRefusal(message: string, code: string) {
  return new ClientError(
    {
      data: null,
      errors: [{ message, path: ['resolveAIConfig'], extensions: { code } }],
      status: 200,
      headers: new Headers(),
    } as unknown as ConstructorParameters<typeof ClientError>[0],
    { query: AI_CONFIG_READINESS_QUERY, variables: {} },
  );
}

/** Where the runtime's resolution lands for this agent, or how it refuses. */
type Resolution = { apiKey?: string | null; params?: unknown; ownerType: string; provider?: string; model?: string; effectiveEndpoint?: string | null } | Error;
/** The server's default endpoint per provider (hadron-server aiEndpoint.ts), as ResolvedAiConfig reports it. */
const SERVER_DEFAULT_ENDPOINT: Record<string, string | null> = {
  anthropic: 'https://api.anthropic.com/v1',
  openai: 'https://api.openai.com/v1',
  glm: 'https://api.z.ai/api/paas/v4',
  bedrock: null,
};
const inheritedFromOrg: Resolution = { ownerType: 'ORGANIZATION' };

const readinessCalls: unknown[] = [];

function routeMyOrgs(data: { organizations: unknown[]; ownedAgents?: unknown[] }, resolution: Resolution = { ownerType: 'AGENT' }) {
  readinessCalls.length = 0;
  mockRequest.mockImplementation(async (query: string, vars: unknown) => {
    // portal#3063: the Tester finds the Agent by ref, then reads that Agent's one organization.
    // `organizations` is what the caller is in; an Agent of none of them is not listed.
    const orgs = data.organizations as Array<{ id: string; name: string; agents?: Array<{ id: string }> }>;
    if (query === TESTER_AGENT_QUERY) {
      const ref = (vars as { ref: string }).ref;
      for (const o of orgs) {
        const a = (o.agents ?? []).find((x) => x.id === ref);
        if (a) return { agent: { ...a, organizationId: o.id } };
      }
      const owned = ((data.ownedAgents ?? []) as Array<{ id: string }>).find((x) => x.id === ref);
      return { agent: owned ? { ...owned, organizationId: null } : null };
    }
    if (query === ORG_LISTED_AGENTS_QUERY) {
      const org = orgs.find((o) => o.id === (vars as { ref: string }).ref);
      return { organization: org ? { id: org.id, name: org.name, agents: org.agents ?? [] } : null };
    }
    if (query === MY_AGENTS_QUERY) {
      const agents = data.ownedAgents ?? [];
      return { agents: { items: agents, total: agents.length } };
    }
    if (query === AI_CONFIG_READINESS_QUERY) {
      readinessCalls.push(vars);
      if (resolution instanceof Error) throw resolution;
      return {
        resolveAIConfig: {
          name: 'default',
          apiKey: 'apiKey' in resolution ? resolution.apiKey : 'synthetic-usable-key',
          params: resolution.params,
          provider: resolution.provider ?? 'anthropic',
          model: resolution.model ?? 'claude-x',
          ownerType: resolution.ownerType,
          effectiveEndpoint:
            'effectiveEndpoint' in resolution
              ? resolution.effectiveEndpoint
              : (SERVER_DEFAULT_ENDPOINT[resolution.provider ?? 'anthropic'] ?? null),
        },
      };
    }
    return { findNodes: { hits: [] } };
  });
}

const orgA = {
  id: 'org-a', name: 'Org A', urn: 'urn:org:a',
  members: [], memories: [], agents: [], apps: [],
  subscriptions: [], exchangeConnections: [],
};
const agentConfigured = {
  id: 'agent-aaa',
  organizationId: 'org-a',
  name: 'Configured Agent',
  urn: 'urn:agent:a',
  systemMemoryId: 'sys-mem-a',
  memoryItems: [],
  aiProvider: 'anthropic',
  hasAiApiKey: true,
};
const agentUnconfigured = {
  ...agentConfigured,
  id: 'agent-bbb',
  name: 'Unconfigured Agent',
  urn: 'urn:agent:b',
  aiProvider: null,
  hasAiApiKey: false,
};
const personalAgent = {
  ...agentConfigured,
  id: 'agent-personal',
  organizationId: null,
  name: 'My Agent',
  urn: 'hrn:agent:owner:my-agent',
  systemMemoryId: null,
  visibility: 'PUBLIC',
};

describe('/app/agents/[id]/test loader', () => {
  // portal#2683: the Tester runs under an App that installs the Agent, chosen by name, never searched for.
  const lite = (id: string, name: string) => ({ id, name, urn: `hrn:app:hadronmemory.com:${id}`, organizationId: null, agents: [], appAgents: [] });
  function routeApps(handlers: { orgApps?: unknown[] | Error; ownedApps?: unknown[] | Error }) {
    routeMyOrgs({ organizations: [{ ...orgA, agents: [agentConfigured] }] });
    const base = mockRequest.getMockImplementation()!;
    mockRequest.mockImplementation(async (query: string, vars: unknown) => {
      for (const [doc, h] of [[AGENT_APPS_QUERY, handlers.orgApps], [AGENT_OWNED_APPS_QUERY, handlers.ownedApps]] as const) {
        if (query !== doc) continue;
        if (h instanceof Error) throw h;
        return { apps: { items: h ?? [], total: (h ?? []).length } };
      }
      return base(query, vars);
    });
  }

  it('portal#2683: offers the Apps that install the Agent, member-org and own, once each, by name', async () => {
    routeApps({ orgApps: [lite('b', 'Beta'), lite('a', 'Alpha')], ownedApps: [lite('a', 'Alpha'), lite('c', 'Gamma')] });
    const load = await importLoad();
    const result = (await load(ev({ agentId: 'agent-aaa' }))) as { apps: unknown[]; appsError: boolean };
    expect(result.appsError).toBe(false);
    expect(result.apps).toEqual([
      { id: 'a', name: 'Alpha', urn: 'hrn:app:hadronmemory.com:a' },
      { id: 'b', name: 'Beta', urn: 'hrn:app:hadronmemory.com:b' },
      { id: 'c', name: 'Gamma', urn: 'hrn:app:hadronmemory.com:c' },
    ]);
    // Both reads filter on this Agent's install.
    const calls = mockRequest.mock.calls.filter((c) => c[0] === AGENT_APPS_QUERY || c[0] === AGENT_OWNED_APPS_QUERY);
    expect(calls.every((c) => (c[1] as { agentId: string }).agentId === 'agent-aaa')).toBe(true);
  });

  it('portal#2683: an Agent installed nowhere has no Apps and no error', async () => {
    routeApps({});
    const load = await importLoad();
    const result = (await load(ev({ agentId: 'agent-aaa' }))) as { apps: unknown[]; appsError: boolean };
    expect(result).toMatchObject({ apps: [], appsError: false });
  });

  it.each([['member-org', { orgApps: new Error('outage') }], ['own', { ownedApps: new Error('outage') }]])(
    'portal#2683: a failed %s Apps read is appsError, never "installed nowhere"',
    async (_label, handlers) => {
      routeApps(handlers);
      const load = await importLoad();
      const result = (await load(ev({ agentId: 'agent-aaa' }))) as { apps: unknown[]; appsError: boolean };
      expect(result).toMatchObject({ apps: [], appsError: true });
    },
  );

  it('#1226: a failed fixtures read (even a later page) is fixturesError, never an empty fixture list', async () => {
    routeMyOrgs({ organizations: [{ ...orgA, agents: [agentConfigured] }] });
    const base = mockRequest.getMockImplementation()!;
    const node = (i: number) => ({ node: { id: `n${i}`, loc: `fixtures:f${i}`, memoryId: 'sys-mem-a', data: null } });
    mockRequest.mockImplementation(async (query: string, vars: unknown) => {
      if (query === FIXTURE_NODES_QUERY) {
        if ((vars as { offset: number }).offset > 0) throw new Error('page 2 outage');
        return { findNodes: { hits: [node(1), node(2)] } };
      }
      return base(query, vars);
    });
    const load = await importLoad();
    const result = (await load(ev({ agentId: 'agent-aaa' }))) as { fixtures: unknown[]; fixturesError: boolean };
    expect(result.fixturesError).toBe(true);
    // Not the first page presented as the whole list.
    expect(result.fixtures).toEqual([]);
  });

  it('#1226: a healthy read reports no fixturesError', async () => {
    routeMyOrgs({ organizations: [{ ...orgA, agents: [agentConfigured] }] });
    const load = await importLoad();
    expect(((await load(ev({ agentId: 'agent-aaa' }))) as { fixturesError: boolean }).fixturesError).toBe(false);
  });

  it('returns agent + org + llmProviderConfigured=true for a configured agent', async () => {
    routeMyOrgs({ organizations: [{ ...orgA, agents: [agentConfigured] }] });
    const load = await importLoad();
    const result = (await load(ev({ agentId: 'agent-aaa' }))) as {
      agent: typeof agentConfigured;
      org: typeof orgA;
      llmProviderConfigured: boolean;
      fixtures: unknown[];
    };
    expect(result.agent.id).toBe('agent-aaa');
    expect(result.org.id).toBe('org-a');
    expect(result.llmProviderConfigured).toBe(true);
    expect(result.fixtures).toEqual([]);
    expect(mockRequest).toHaveBeenCalledWith(FIXTURE_NODES_QUERY, { limit: 500, offset: 0, memoryIds: ['sys-mem-a'] });
    expect(mockRequest.mock.calls.map(([query]) => query)).not.toContain(MY_AGENTS_QUERY);
  });

  it('loads a user-owned agent through the server-owned scope without an organization', async () => {
    routeMyOrgs({ organizations: [], ownedAgents: [personalAgent] });
    const load = await importLoad();
    const result = (await load(ev({ agentId: personalAgent.id, isConsumerMode: true }))) as {
      agent: typeof personalAgent;
      org: null;
      llmProviderConfigured: boolean;
    };
    expect(result.agent.id).toBe(personalAgent.id);
    expect(result.org).toBeNull();
    expect(result.llmProviderConfigured).toBe(true);
    expect(mockRequest.mock.calls.map(([query]) => query)).toContain(MY_AGENTS_QUERY);
  });

  it('keeps a user-owned agent visible when the separate AI-config gate refuses its owner', async () => {
    routeMyOrgs(
      { organizations: [], ownedAgents: [personalAgent] },
      gqlRefusal('Forbidden', 'INTERNAL_SERVER_ERROR'),
    );
    const load = await importLoad();
    const result = (await load(ev({ agentId: personalAgent.id }))) as {
      agent: typeof personalAgent;
      llm: unknown;
    };
    expect(result.agent.id).toBe(personalAgent.id);
    expect(result.llm).toEqual({ status: 'unavailable', detail: 'Something went wrong on our side.' });
  });

  it('conceals an unrelated user-owned agent even when it is PUBLIC', async () => {
    routeMyOrgs({ organizations: [], ownedAgents: [personalAgent] });
    const load = await importLoad();
    let thrown: unknown;
    try {
      await load(ev({ agentId: 'someone-elses-public-agent' }));
    } catch (e) {
      thrown = e;
    }
    expect((thrown as { status: number }).status).toBe(404);
    expect(JSON.stringify((thrown as { body: unknown }).body)).not.toContain(personalAgent.name);
    expect(mockRequest.mock.calls.map(([query]) => query)).not.toContain(AI_CONFIG_READINESS_QUERY);
  });

  it('returns the same 404 for a missing agent', async () => {
    routeMyOrgs({ organizations: [], ownedAgents: [] });
    const load = await importLoad();
    await expect(load(ev({ agentId: 'does-not-exist' }))).rejects.toMatchObject({ status: 404 });
    expect(mockRequest.mock.calls.map(([query]) => query)).not.toContain(AI_CONFIG_READINESS_QUERY);
  });

  it('returns llmProviderConfigured=false when nothing resolves for the agent', async () => {
    routeMyOrgs(
      { organizations: [{ ...orgA, agents: [agentUnconfigured] }] },
      gqlRefusal("No AI config 'default' available in this context", 'NoAiConfigAvailableError'),
    );
    const load = await importLoad();
    const result = (await load(ev({ agentId: 'agent-bbb' }))) as {
      agent: typeof agentUnconfigured;
      llmProviderConfigured: boolean;
      llm: unknown;
    };
    expect(result.llmProviderConfigured).toBe(false);
    expect(result.llm).toEqual({
      status: 'not-configured',
      detail: "No AI config 'default' available in this context",
    });
    // Loader still succeeds — page renders the read-only "configure LLM" panel
    expect(result.agent.id).toBe('agent-bbb');
  });

  describe('#928 — readiness is the runtime resolution, not Agent.hasAiApiKey', () => {
    it('is READY for an agent with no key of its own that inherits a valid Org default', async () => {
      // hasAiApiKey is false (no Agent-owned default); the resolver walks on
      // to the Org's config, exactly as a chat turn does.
      routeMyOrgs({ organizations: [{ ...orgA, agents: [agentUnconfigured] }] }, inheritedFromOrg);
      const load = await importLoad();
      const result = (await load(ev({ agentId: 'agent-bbb' }))) as { llmProviderConfigured: boolean; llm: unknown };
      expect(result.llmProviderConfigured).toBe(true);
      expect(result.llm).toEqual({
        status: 'ready',
        name: 'default',
        ownerType: 'ORGANIZATION',
        provider: 'anthropic',
        model: 'claude-x',
      });
    });

    it('asks exactly what the runtime asks: the `default` config for this agent, no app', async () => {
      routeMyOrgs({ organizations: [{ ...orgA, agents: [agentConfigured] }] });
      const load = await importLoad();
      await load(ev({ agentId: 'agent-aaa' }));
      expect(readinessCalls).toEqual([{ name: 'default', agentRef: 'agent-aaa' }]);
    });

    it('is NOT ready when the agent reports a key but nothing usable resolves (the old check said ready)', async () => {
      // The inverse of the inherited case: a stale or disabled local config.
      routeMyOrgs(
        { organizations: [{ ...orgA, agents: [agentConfigured] }] },
        gqlRefusal(
          "No AI config 'default' available in this context — config 'default' at the AGENT level has no API key stored",
          'NoAiConfigAvailableError',
        ),
      );
      const load = await importLoad();
      const result = (await load(ev({ agentId: 'agent-aaa' }))) as { llmProviderConfigured: boolean; llm: { status: string; detail: string } };
      expect(result.llmProviderConfigured).toBe(false);
      expect(result.llm.status).toBe('not-configured');
      expect(result.llm.detail).toContain('has no API key stored');
    });

    it('an unknown fault is `unavailable` with generic copy', async () => {
      routeMyOrgs({ organizations: [{ ...orgA, agents: [agentConfigured] }] }, gqlRefusal('Forbidden', 'INTERNAL_SERVER_ERROR'));
      const load = await importLoad();
      const result = (await load(ev({ agentId: 'agent-aaa' }))) as { llmProviderConfigured: boolean; llm: unknown };
      expect(result.llmProviderConfigured).toBe(false);
      expect(result.llm).toEqual({ status: 'unavailable', detail: 'Something went wrong on our side.' });
    });

    it('a transport failure is `unavailable` WITHOUT its message, which can carry the request (#468)', async () => {
      const leaky = new Error('GraphQL Error: {"query":"query AiConfigReadiness…","variables":{"agentRef":"agent-aaa"}}');
      routeMyOrgs({ organizations: [{ ...orgA, agents: [agentConfigured] }] }, leaky);
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const load = await importLoad();
      const result = (await load(ev({ agentId: 'agent-aaa' }))) as { llm: unknown };
      expect(result.llm).toEqual({ status: 'unavailable', detail: null });
      expect(JSON.stringify(result)).not.toContain('AiConfigReadiness');
      // …and it IS logged, being a failure to reach the server at all.
      expect(warn).toHaveBeenCalledTimes(1);
      warn.mockRestore();
    });

    it('does not log a refusal the server gave (the non-admin case is an answer, not an outage)', async () => {
      routeMyOrgs({ organizations: [{ ...orgA, agents: [agentConfigured] }] }, gqlRefusal('Forbidden', 'INTERNAL_SERVER_ERROR'));
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const load = await importLoad();
      await load(ev({ agentId: 'agent-aaa' }));
      expect(warn).not.toHaveBeenCalled();
      warn.mockRestore();
    });

    it('#958 — a config the runtime would refuse is NOT ready, in the runtime\'s own words', async () => {
      routeMyOrgs(
        { organizations: [{ ...orgA, agents: [agentConfigured] }] },
        { ownerType: 'ORGANIZATION', provider: 'openai', effectiveEndpoint: 'https://proxy.example.com/v1' },
      );
      const load = await importLoad();
      const result = (await load(ev({ agentId: 'agent-aaa' }))) as { llmProviderConfigured: boolean; llm: { status: string; detail: string } };
      expect(result.llmProviderConfigured).toBe(false);
      expect(result.llm.status).toBe('unavailable');
      expect(result.llm.detail).toMatch(/custom endpoint \(proxy\.example\.com\)/);
    });

    it('#958 — openai-compatible is not ready either; an openai config at its default host still is', async () => {
      routeMyOrgs({ organizations: [{ ...orgA, agents: [agentConfigured] }] }, { ownerType: 'AGENT', provider: 'openai-compatible', effectiveEndpoint: 'https://llm.example.com/v1' });
      const load = await importLoad();
      let result = (await load(ev({ agentId: 'agent-aaa' }))) as { llm: { status: string; detail?: string } };
      expect(result.llm.status).toBe('unavailable');
      expect(result.llm.detail).toMatch(/"openai-compatible" provider/);
      routeMyOrgs({ organizations: [{ ...orgA, agents: [agentConfigured] }] }, { ownerType: 'AGENT', provider: 'openai' });
      result = (await load(ev({ agentId: 'agent-aaa' }))) as { llm: { status: string } };
      expect(result.llm.status).toBe('ready');
    });

    it('#958 — a server without effectiveEndpoint is `unavailable` in words, not a raw GraphQL error', async () => {
      routeMyOrgs(
        { organizations: [{ ...orgA, agents: [agentConfigured] }] },
        gqlRefusal('Cannot query field "effectiveEndpoint" on type "ResolvedAiConfig".', 'GRAPHQL_VALIDATION_FAILED'),
      );
      const load = await importLoad();
      const result = (await load(ev({ agentId: 'agent-aaa' }))) as { llm: { status: string; detail: string } };
      expect(result.llm.status).toBe('unavailable');
      expect(result.llm.detail).toMatch(/may be older than this portal/);
    });

    it('reads presence server-side but never returns credential-bearing fields', async () => {
      expect(AI_CONFIG_READINESS_QUERY).toMatch(/\bapiKey\b/);
      expect(AI_CONFIG_READINESS_QUERY).not.toMatch(/\bparams\b/);
      routeMyOrgs({ organizations: [{ ...orgA, agents: [agentConfigured] }] }, {
        ownerType: 'AGENT', apiKey: 'synthetic-key-must-not-serialize', params: { key: 'synthetic-param-must-not-serialize' },
      });
      const result = await (await importLoad())(ev({ agentId: 'agent-aaa' }));
      expect(JSON.stringify(result)).not.toContain('synthetic-key-must-not-serialize');
      expect(JSON.stringify(result)).not.toContain('synthetic-param-must-not-serialize');
      expect((result as { llm: unknown }).llm).toEqual({ status: 'ready', name: 'default', ownerType: 'AGENT', provider: 'anthropic', model: 'claude-x' });
    });

    it.each(['anthropic', 'openai', 'glm', 'bedrock'])('identity-only %s is unavailable', async (provider) => {
      routeMyOrgs({ organizations: [{ ...orgA, agents: [agentConfigured] }] }, { ownerType: 'HADRON_SERVER', provider, apiKey: null });
      const result = await (await importLoad())(ev({ agentId: 'agent-aaa' }));
      expect((result as { llm: unknown }).llm).toEqual({ status: 'unavailable', detail: expect.stringMatching(/credential.*not available/i) });
      expect((result as { llmProviderConfigured: boolean }).llmProviderConfigured).toBe(false);
    });
  });

  it('404s when the agent is not in any of the user member orgs (FR-005 no-leak)', async () => {
    routeMyOrgs({ organizations: [{ ...orgA, agents: [agentConfigured] }] });
    const load = await importLoad();
    let thrown: unknown;
    try {
      await load(ev({ agentId: 'agent-not-here' }));
    } catch (e) {
      thrown = e;
    }
    expect((thrown as { status: number }).status).toBe(404);
    // Body must NOT leak agent-aaa's fields
    const body = JSON.stringify((thrown as { body: unknown }).body);
    expect(body).not.toContain('Configured Agent');
    expect(body).not.toContain('urn:agent:a');
  });

  it('lets an agent or organization read error propagate (no silent 404)', async () => {
    mockRequest.mockRejectedValueOnce(new Error('graphql blew up'));
    const load = await importLoad();
    let thrown: unknown;
    try {
      await load(ev({ agentId: 'agent-aaa' }));
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeDefined();
    const status = (thrown as { status?: number }).status;
    // Must not be a SvelteKit 404 — same lesson as spec 018.
    expect(status === undefined || status >= 500).toBe(true);
  });

  it('answers an owned-agent lookup error with the fixed Tester 500, never a false 404 (portal#2099)', async () => {
    mockRequest.mockImplementation(async (query: string) => {
      if (query === TESTER_AGENT_QUERY) return { agent: { id: personalAgent.id, organizationId: null } };
      if (query === MY_AGENTS_QUERY) throw new Error('owned scope unavailable');
      throw new Error('unexpected query');
    });
    const load = await importLoad();
    await expect(load(ev({ agentId: personalAgent.id, isConsumerMode: true }))).rejects.toMatchObject({ status: 500, body: { message: 'The Agent Tester could not be loaded. Please try again.' } });
  });
});

// Error envelopes can embed successful partial data and request variables.
it('readiness transport diagnostics never log the raw response envelope', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const error = Object.assign(new Error('synthetic-key-in-transport'), {
      response: { data: { resolveAIConfig: { apiKey: 'synthetic-key-in-transport', params: { secret: 'synthetic-param' } } } },
    });
    routeMyOrgs({ organizations: [{ ...orgA, agents: [agentConfigured] }] }, error);
    const result = await (await importLoad())(ev({ agentId: 'agent-aaa' }));
    expect((result as { llm: unknown }).llm).toEqual({ status: 'unavailable', detail: null });
    expect(warn).toHaveBeenCalled();
    expect(JSON.stringify(warn.mock.calls)).not.toContain('synthetic-key-in-transport');
    expect(JSON.stringify(result)).not.toContain('synthetic-key-in-transport');
    expect(JSON.stringify(warn.mock.calls)).not.toContain('synthetic-param');
  } finally { warn.mockRestore(); }
});
