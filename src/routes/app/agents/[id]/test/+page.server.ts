import { error } from '@sveltejs/kit';
import { gqlClient } from '$lib/server/api';
import { AGENT_APPS_QUERY, AGENT_OWNED_APPS_QUERY, AI_CONFIG_READINESS_QUERY, FIXTURE_NODES_QUERY } from '$lib/server/queries';
import { extractGqlError, extractGqlErrorCode } from '$lib/server/gqlError';
import { decodeFixture, summarize, type FixtureSummary } from '$lib/server/agent-tester/fixture-codec';
import { requireTesterAgent } from '$lib/server/agent-tester/resolve-agent';
import type { PageServerLoad } from './$types';
import { drainFindNodes, fetchAllItems } from '$lib/server/paginate';
import { t } from '$lib/i18n/t';

const KNOWN_ERROR_CLASSES = ['TypeError', 'RangeError', 'SyntaxError', 'ReferenceError', 'EvalError', 'URIError', 'AggregateError'];

/**
 * A fixed label for a failure that carries no server code (portal#2106 row 5).
 * `Error.name` is a writable string an upstream wrapper may fill with request
 * details, so it is never logged: the class comes from the prototype chain's
 * built-in constructors, and anything else is plain 'Error' (or 'non-Error').
 */
function errorClassLabel(e: unknown): string {
  if (!(e instanceof Error)) return 'non-Error';
  return KNOWN_ERROR_CLASSES.find((c) => e instanceof ((globalThis as Record<string, unknown>)[c] as new () => Error)) ?? 'Error';
}

// Spec 019 — Agent Chat Tester. Organization agents come from the caller's
// organizations; user-owned agents come from the server's ownedByMe scope.
// Neither list includes an unrelated private agent, so misses share one 404.
export const load: PageServerLoad = async ({ params, locals }) => {
  const client = gqlClient(locals.token);
  // portal#2099: a failed lookup (org list, ownedByMe, manage read) is one fixed
  // Tester 500 that never carries server text. A miss stays the 404 and the
  // server's own `startChat` refusal stays authoritative.
  const resolved = await requireTesterAgent(client, locals.user?.id, params.id).catch((e: unknown) => {
    // An HttpError below skips handleError's log, so keep the diagnosis: the
    // server's error code, or a fixed class label when it has none; never its
    // message or `name` (graphql-request packs the request into it).
    console.error('[agent-tester] lookup failed:', extractGqlErrorCode(e) ?? errorClassLabel(e));
    throw error(500, t('agent-tester.load-failed', 'The Agent Tester could not be loaded. Please try again.'));
  });
  if (!resolved) throw error(404, 'Agent not found or no longer available');
  const { agent, org } = resolved;

  // #928: readiness is what the tester's RUNTIME would resolve, asked of the
  // same resolver. It used to be `Agent.hasAiApiKey`, which sees only the
  // Agent's own `default` config, so an Agent inheriting a valid Org or Host
  // config was blocked as "not configured" although every turn would have run.
  const llm = await llmReadiness(client, agent.id);
  const llmProviderConfigured = llm.status === 'configured';

  // Fixtures live as system-type nodes at `fixtures:*` in the agent's
  // system memory (Q1 = B). Decode each and surface summaries.
  // Malformed fixtures decode to null and are skipped silently here —
  // T032's FixtureList can show an inline error tile if needed.
  const systemMemoryId = agent.systemMemoryId ?? null;
  let fixtures: FixtureSummary[] = [];
  // Distinct from "no fixtures": a failed read (any page) must not look like an empty list.
  let fixturesError = false;
  if (systemMemoryId) {
    // hrn:node:hadronmemory.com:specs:cor:api:090:02: memory scope lifts only the memory-class exclusion.
    // Fixtures are system-type nodes, so request that independent type too.
    const nodesResult = await drainFindNodes<{ node: {
      id: string; loc: string; memoryId: string; data: unknown;
    } }>(client, FIXTURE_NODES_QUERY, { memoryIds: [systemMemoryId] }).catch(() => null);
    if (!nodesResult) fixturesError = true;
    if (nodesResult) {
      for (const h of nodesResult.findNodes?.hits ?? []) {
        const n = h.node;
        if (n.memoryId !== systemMemoryId) continue;
        if (!n.loc.startsWith('fixtures:')) continue;
        const record = decodeFixture(n.data);
        if (!record) continue;
        fixtures.push(summarize(n.loc, n.id, record));
      }
      fixtures.sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1));
    }
  }

  const { apps, appsError } = await loadTesterApps(client, agent.id);

  return { agent, org, llmProviderConfigured, llm, fixtures, fixturesError, apps, appsError };
};

/** One App the Tester can run under. */
export type TesterApp = { id: string; name: string; urn: string };

/**
 * portal#2683 (hadron-server#5394, hrn:node:hadronmemory.com:specs:cor:cht:010:02): a Tester start runs under an App,
 * named, never searched for. The choices are the Apps that install this Agent and that the caller can see: member-org
 * Apps, plus the caller's own org-less ones (`apps()` routes on org membership, so those need `ownedByMe`). The
 * server still judges the install and the caller's part in it on every start. A failed read is `appsError`, never an
 * empty list: "this Agent is installed nowhere" must not be said about an outage.
 */
async function loadTesterApps(client: ReturnType<typeof gqlClient>, agentId: string): Promise<{ apps: TesterApp[]; appsError: boolean }> {
  try {
    const [inOrgs, owned] = await Promise.all([
      fetchAllItems<TesterApp>(client, AGENT_APPS_QUERY, 'apps', { agentId }),
      fetchAllItems<TesterApp>(client, AGENT_OWNED_APPS_QUERY, 'apps', { agentId }),
    ]);
    const byId = new Map<string, TesterApp>();
    // Explicit projection: the lite fragment also carries agents and installs the picker does not need.
    for (const a of [...inOrgs, ...owned]) if (!byId.has(a.id)) byId.set(a.id, { id: a.id, name: a.name, urn: a.urn });
    return { apps: [...byId.values()].sort((a, b) => a.name.localeCompare(b.name)), appsError: false };
  } catch (e) {
    console.error('[agent-tester] app lookup failed:', extractGqlErrorCode(e) ?? errorClassLabel(e));
    return { apps: [], appsError: true };
  }
}

/**
 * #928 — whether the tester can run, as far as the portal can tell before it asks.
 *
 * portal#2994: the server runs every Tester turn (`runChatTurn`, hadron-server#1418) with the chat's own stored-key
 * config, so this reads the config's IDENTITY only and never selects its key; the portal's own runtime checks (#958's
 * endpoint refusal, the credential check) no longer apply. The server's refusal at run time is the authority: a chat
 * it will not run (a person's Agent or App, a platform-key or keyless config) is refused then, with its own message.
 *
 * - `configured`: a config resolves. Which level it came from is reported. This is NOT a promise the run will go
 *   (blind review on #3052): the run uses the chosen App and the server's own eligibility rules, which the portal
 *   can't ask ahead of time, so the page says which config it found and leaves the verdict to the run.
 * - `not-configured`: NoAiConfigAvailableError, in the server's words (they name the config and level when a nearer
 *   config exists without a key, spec 036).
 * - `unavailable`: any other refusal, shown verbatim.
 */
export type LlmReadiness =
  | { status: 'configured'; name: string; ownerType: string; provider: string; model: string }
  | { status: 'not-configured'; detail: string | null }
  | { status: 'unavailable'; detail: string | null };

async function llmReadiness(client: ReturnType<typeof gqlClient>, agentId: string): Promise<LlmReadiness> {
  try {
    const r = await client.request<{
      resolveAIConfig: { name: string; ownerType: string; provider: string; model: string };
    }>(AI_CONFIG_READINESS_QUERY, { name: 'default', agentRef: agentId });
    const { name, ownerType, provider, model } = r.resolveAIConfig;
    return { status: 'configured', name, ownerType, provider, model };
  } catch (e: unknown) {
    // Only the SERVER's answer is shown. A transport failure's message is not:
    // graphql-request packs the request into it (the #468 leak), so it gets
    // the page's generic copy instead (@copilot on #932).
    const detail = serverErrorMessage(e);
    if (extractGqlErrorCode(e) === 'NoAiConfigAvailableError') return { status: 'not-configured', detail };
    // A refusal the server gave (a non-admin's Forbidden) is an expected
    // answer, not an outage; only a failure to get one is logged.
    if (detail === null) console.warn('[agent-tester] LLM readiness check failed');
    return { status: 'unavailable', detail };
  }
}

/** The server's own error message, or null when the failure never reached it. */
function serverErrorMessage(e: unknown): string | null {
  const errors = (e as { response?: { errors?: Array<{ message?: unknown }> } } | null)?.response?.errors;
  const message = errors?.[0]?.message;
  return typeof message === 'string' && message !== '' ? extractGqlError(e, '', ['NoAiConfigAvailableError', 'FORBIDDEN', 'UNAUTHENTICATED', 'GRAPHQL_VALIDATION_FAILED']) : null;
}
