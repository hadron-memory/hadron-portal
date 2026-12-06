import { error, redirect } from '@sveltejs/kit';
import { ClientError } from 'graphql-request';
import { gqlClient } from '$lib/server/api';
import { AGENT_TASK_REF_QUERY, EVENT_APP_QUERY, PUBLIC_ORGANIZATION_ROUTE_QUERY, RESOLVE_URN_QUERY } from '$lib/server/queries';
import { appRefOfEventUrn } from '$lib/server/app-activity';
import { EVENT_NOT_FOUND } from '$lib/activity/types';
import { extractGqlErrorCode } from '$lib/server/gqlError';
import { taskHref } from '$lib/agent-tasks/handle';
import { loadTicker } from '$lib/server/tickers';
import { withQuery } from '$lib/safeRedirect';
import { normalizeUrn } from '$lib/urn/parse-urn';
import { encodeUrnPathSegment } from '$lib/urn/encode-urn-segment';
import type { PageServerLoad } from './$types';

/**
 * #262 — URN resolver route. Takes a Hadron URN in a single path segment
 * (URNs are colon-delimited, never slash-delimited, so the whole URN fits
 * one SvelteKit segment) and 307-redirects to the resource's canonical
 * PK-based page. URN links are stable, shareable aliases that survive PK
 * changes; the canonical page stays the single real page per resource.
 *
 * Resolution + access control live entirely in the server's `resolveUrn`
 * query, which returns null both for unresolvable URNs and for resources
 * the caller can't reach — so a no-access URN 404s exactly like a
 * nonexistent one, never disclosing existence. The route is namespaced
 * under `/app/u/` so a bare `[urn]` can't shadow the static `/app/*`
 * children (dashboard, agents, …).
 *
 * #761 — the redirect carries the incoming QUERY STRING through to the
 * canonical page. A URN link is the form we ask people to share, so every
 * deep link the portal has deliberately made linkable (`?tab=`, `?chat=`,
 * the #739 worklog filters) travels through here; dropping the query landed
 * the reader on the target's default view, having resolved and rendered
 * without erroring. That is the expensive kind of wrong — it looks like it
 * worked. The fragment needs no handling: browsers never send it, and
 * re-apply the original to a redirect target that carries none.
 */
type UrnResolution = {
  kind: 'memory' | 'node' | 'agent' | 'org' | 'app' | 'user' | 'worker' | 'eventcode' | 'agenttask';
  id: string;
  memoryId: string | null;
  organizationId: string | null;
};

const KNOWN_KINDS = new Set<UrnResolution['kind']>([
  'memory',
  'node',
  'agent',
  'org',
  'app',
  'user',
  // #735: the server has resolved `hrn:worker:` since #991, but the portal had
  // no page for it — so every worker identity signature required by
  // hadron-server#1008 landed the reader on this route's 404. That is the
  // opposite of what a signature is for, and it made the platform look like it
  // was pointing at something that did not exist.
  'worker',
  // #1360, renamed by #2654 / hadron-server#3669:
  // `hrn:eventcode:<root>:<agent-slug>:<code>` resolves to the register entry's
  // node.
  'eventcode',
  // #1914 / hadron-server#3878: `hrn:agenttask:<root>:<app-slug>:<handle>`. The
  // resolution carries the task id and no App id, so `taskPath` reads the App
  // from the task itself.
  'agenttask',
]);

/**
 * #1846 slice B — membership still wins through resolveUrn. Only when that
 * member-only resolution is absent/denied may an org-shaped URN use the
 * server's closed public projection. Other kinds never get this fallback.
 * Select just the id: this route redirects and must not invoke profile lists.
 */
async function publicOrganizationPath(urn: string, token: string | null | undefined): Promise<string | null> {
  if (!/^(?:hrn|urn):org:/i.test(urn)) return null;
  const { publicOrganization } = await gqlClient(token).request<{
    publicOrganization: { id: string } | null;
  }>(PUBLIC_ORGANIZATION_ROUTE_QUERY, { ref: urn });
  return publicOrganization ? `/app/org/${publicOrganization.id}` : null;
}

export const load: PageServerLoad = async ({ params, locals, url, parent }) => {
  const urn = normalizeUrn(params.urn);
  if (/^(?:hrn|urn):appevent:/i.test(urn)) {
    const target = await appEventPath(urn, locals.token, url.search);
    await parent();
    redirect(307, target);
  }

  // #1213: ticker and generic resolution share this rejection boundary.
  // #567: a URN the server *rejects* (GraphQL error) must not surface as an
  // unhandled 500 — but only KNOWN rejection codes are mapped, and only when
  // the ClientError actually carries a GraphQL errors payload (graphql-request
  // also uses ClientError for transport-level failures, which have none).
  // Validation codes → 400; expired/missing auth → the same signin redirect
  // the app hooks issue; not-found/no-access codes → the existence-hiding 404.
  // Everything else — internal server errors, unknown codes, payload-less
  // transport failures, non-GraphQL exceptions — rethrows so a genuine outage
  // stays a distinguishable 500 (see hrn:node:hadronmemory.com:hadron-portal:review:no-silent-loader-catch).
  let resolveUrn: UrnResolution | null;
  try {
    // portal#1099 — `resolveUrn` doesn't resolve ticker URNs yet (hrn:node:hadronmemory.com:specs:cor:agt:080:01
    // lists that as partly built), but `ticker(ref:)` takes one and runs the
    // ticker's own read gate, answering null for a missing ticker and an
    // unreachable one alike — and null `app` when the reader can't read the
    // App (#1209), which is the same ordinary not-found here. So a ticker link
    // resolves here, with the same no-oracle 404 and the same temporary
    // redirect as every other kind.
    if (urn.startsWith('hrn:ticker:')) {
      const ticker = await loadTicker(gqlClient(locals.token), urn);
      if (!ticker?.app) throw error(404, notFoundMessage(urn));
      // #1738 (Refs #1394): wait for the app layout's active-org cookie write before redirecting.
      await parent();
      redirect(307, withQuery(`/app/apps/${ticker.app.id}/tickers/${ticker.id}`, url.search));
    }

    ({ resolveUrn } = await gqlClient(locals.token).request<{
      resolveUrn: UrnResolution | null;
    }>(RESOLVE_URN_QUERY, { urn }));
  } catch (err) {
    if (err instanceof ClientError && err.response?.errors?.length) {
      const code = (err.response.errors[0].extensions as { code?: string } | undefined)?.code;
      if (code === 'BAD_USER_INPUT' || code === 'GRAPHQL_VALIDATION_FAILED') {
        // #694: the server rejected the spelling outright, so the shape hint is
        // even more useful here than on a null resolution — this reader is
        // definitely holding a malformed URN rather than a dead one.
        const hint = shapeHint(urn);
        throw error(400, `"${urn}" is not a valid Hadron URN.${hint ? ` ${hint}` : ''}`);
      }
      if (code === 'UNAUTHENTICATED' || code === 'SESSION_EXPIRED') {
        // #761: `url.search` too — signing in to reach a deep link must not be
        // what costs you the deep link's state.
        redirect(
          303,
          `/signin?redirect=${encodeURIComponent(withQuery(`/app/u/${encodeUrnPathSegment(params.urn)}`, url.search))}`,
        );
      }
      if (
        code === 'NOT_FOUND' ||
        code === 'NODE_NOT_FOUND' ||
        code === 'FORBIDDEN' ||
        code === 'PERMISSION_DENIED'
      ) {
        const publicTarget = await publicOrganizationPath(urn, locals.token);
        if (publicTarget) {
          // #1738 (Refs #1394): wait for the app layout's active-org cookie write before redirecting.
          await parent();
          redirect(307, withQuery(publicTarget, url.search));
        }
        throw error(404, notFoundMessage(urn));
      }
    }
    throw err;
  }

  // #2654, ruling 0251: the retired `action` spelling names nothing. A server
  // that still answers it gets the same neutral page as a null resolution.
  if ((resolveUrn?.kind as string | undefined) === 'action') throw error(404, notFoundMessage(urn));

  if (!resolveUrn) {
    const publicTarget = await publicOrganizationPath(urn, locals.token);
    if (publicTarget) {
      // #1738 (Refs #1394): wait for the app layout's active-org cookie write before redirecting.
      await parent();
      redirect(307, withQuery(publicTarget, url.search));
    }
    throw error(404, notFoundMessage(urn));
  }

  // #1914: a task's page lives under its App, which the resolution does not
  // carry. Read it through the caller's own readable-task gate: a task the
  // caller cannot read answers null there exactly as it did in the resolver, so
  // both read as the one existence-hiding 404.
  const target = resolveUrn.kind === 'agenttask' ? await taskPath(resolveUrn.id, locals.token, urn) : canonicalPath(resolveUrn);
  if (!target) {
    if (!KNOWN_KINDS.has(resolveUrn.kind)) {
      // A kind the server resolved but the portal has no canonical page for.
      throw error(404, `No canonical portal page for "${resolveUrn.kind}" URNs.`);
    }
    // Known kind, but a required parent id was missing (node without memoryId,
    // app without organizationId) — a malformed/incomplete resolution rather
    // than a normal not-found. Surface that explicitly instead of redirecting
    // to a broken path.
    throw error(
      500,
      `Incomplete resolution for "${urn}": the ${resolveUrn.kind} is missing the ids needed to build its page.`,
    );
  }

  // 307 (temporary, method-preserving) — NOT 308, and this is a durable
  // platform contract rather than a local preference:
  // `hrn:node:hadronmemory.com:specs:cor:api:230:01` makes the temporary
  // redirect load-bearing in BOTH directions. A permanent
  // redirect would be cached by browsers/proxies and bypass this resolver
  // forever, stranding clients on a stale PK (URN aliases deliberately survive
  // PK changes, #262) — AND it would remove the per-visit access re-check,
  // which is what keeps a link a *pointer* rather than a capability: holding
  // one grants nothing, because resolution runs the resource's ordinary read
  // gate every time. That second reason is why a link may safely be handed to
  // someone who cannot open it, and it is the half this comment used to state
  // only in passing. The extra round-trip is the accepted cost.
  // #1738 (Refs #1394): wait for the app layout's active-org cookie write before redirecting.
  await parent();
  redirect(307, withQuery(target, url.search));
};

/**
 * #694 — explain an unresolved URN by the SHAPE OF THE INPUT, never by anything
 * learned about the data.
 *
 * A bare "not found" gives a reader no way to tell a wrong-grammar link from a
 * deleted node from a typo, and the three want completely different reactions.
 * The links this route exists to rescue are permanent — written into Slack
 * threads, node bodies, PR descriptions long before the grammar settled — so
 * "which of those am I looking at" is the reader's actual question.
 *
 * ## Why this is presentation and NOT resolution
 *
 * This runs only AFTER the server has already declined. It never pre-empts a
 * lookup, never rewrites the URN, and never decides that a spelling is
 * unresolvable — `resolveUrn` owns the alias map and is the only thing that can
 * tell an ownership chain from a flat URN. So when the server learns to resolve
 * a form listed here as unsupported, this hint stops appearing on its own,
 * rather than the portal having to be taught twice.
 *
 * ## Why it discloses nothing
 *
 * Per `hrn:node:hadronmemory.com:specs:cor:urn:030:02`, "no such alias" and
 * "aliased entity you may not see" must stay indistinguishable. Every branch
 * here is a statement about the CALLER'S OWN INPUT STRING — its prefix and its
 * separators — and consults NO resource metadata whatsoever.
 *
 * That is the whole non-disclosure property, and it is stronger than the way an
 * earlier draft put it. This is reached down three different paths — a null
 * resolution, a mapped `NOT_FOUND`/`FORBIDDEN` throw, and a `BAD_USER_INPUT`
 * throw — and the last two carry no resolution at all, so "the result is
 * uniformly null by the time we get here" was simply false (@codex on #764).
 *
 * The guarantee that matters is between the two EXISTENCE-HIDING 404 paths: a
 * null resolution and a `NOT_FOUND`/`FORBIDDEN` throw produce byte-identical
 * messages for the same input, which is what a test pins. `BAD_USER_INPUT` is
 * deliberately NOT in that set — it prepends "… is not a valid Hadron URN" and
 * is a 400 — and it does not need to be: that is the server rejecting the
 * caller's STRING, which reveals nothing about whether any resource exists.
 * Saying "the same message on all three paths" overclaimed again (@codex,
 * round 7), in the very comment that had just fixed an overclaim.
 */
/**
 * The `hrn:<type>:` / legacy `urn:<type>:` prefix.
 *
 * The type word may contain HYPHENS — `chat-message`, `ai-config`, `app-mem`,
 * `group-mem`, `app-user` are all real (@copilot on #764). A `[a-z]+` class
 * would classify `hrn:chat-message:…` as prefix-less and then fail to strip it,
 * so both call sites share this one pattern rather than each carrying a copy
 * that can drift.
 */
const URN_SCHEME_PREFIX = /^(hrn|urn):[a-z][a-z-]*:/i;

function shapeHint(urn: string): string | null {
  if (!URN_SCHEME_PREFIX.test(urn)) {
    // The commonest broken spelling in the wild, and the one whose cause is
    // least guessable from "not found": nothing in the string says what KIND of
    // resource it names, so there is no single lookup to perform.
    return (
      `It has no "hrn:<type>:" prefix, so it does not say what kind of resource it names. ` +
      `A fully-qualified URN looks like "hrn:node:<org>:<memory>:<loc>" or "hrn:mem:<org>:<memory>".`
    );
  }

  // A URN that uses BOTH separators is worth naming: it is plausible to
  // hand-write from two half-remembered examples, and otherwise looks exactly
  // like a deleted node.
  //
  // Note what this does NOT say. An earlier draft of this comment claimed such
  // a URN "resolves as neither grammar" — a categorical statement about
  // resolution that the helper cannot support (@codex on #764). All it observes
  // is a separator pattern, after the server has already declined; the decline
  // may have been FORBIDDEN rather than absent, and the server may add an alias
  // for this spelling tomorrow. The returned hint was softened to describe the
  // observation; this comment had kept asserting the old claim, which is the
  // `removing-a-mechanism-leaves-prose-describing-it` shape aimed at my own
  // diff — the compiler checks the message, never the sentence above it.
  //
  // The test is the HIERARCHY separator, not "is there a colon anywhere"
  // bare-loc-ok — a loc shape being described, not a citation.
  // (@codex on #764). A legacy loc routinely contains `:` — `findings:foo` —
  // while only the hierarchy uses `::`, so scanning the whole body flags
  // `hrn:node:acme.com::dev::findings:foo`, a perfectly valid legacy URN, and
  // sends the reader off to fix a spelling that was right. That is worse than
  // the bare message it replaces.
  //
  // So: if `::` appears at all, everything BEFORE the first `::` is hierarchy
  // bare-loc-ok — a loc shape being described, not a citation.
  // and must not itself contain a `:`. `acme.com::dev::findings:foo` → "acme.com",
  // clean. `acme.com:dev::findings` → "acme.com:dev", v2-joined and then v1 —
  // genuinely mixed. Ownership chains pass, since their first atom is the root.
  const body = urn.replace(URN_SCHEME_PREFIX, '');
  const firstChain = body.indexOf('::');
  if (firstChain !== -1 && body.slice(0, firstChain).includes(':')) {
    // Describes what was OBSERVED, not what will happen. "Resolves as neither
    // grammar" was a claim about behaviour this check cannot establish.
    //
    // Kind-agnostic, for the same reason the fallback below is (@codex on
    // #764): this route serves seven kinds, and the example used to be
    // `hrn:node:<org>:<memory>:<loc>` — node-shaped advice handed to a reader
    // holding `hrn:user:alice::extra`, whose kind has no hierarchy at all.
    // I fixed that in the fallback a round earlier and left its sibling branch
    // saying the same wrong thing, which is why the advice now states the rule
    // rather than illustrating one kind's arity.
    return (
      `It uses both the ":" and "::" separators. ` +
      `Use one style throughout — either single colons, or "::" between every level.`
    );
  }

  return null;
}

/** The 404 a reader gets for a URN that resolved to nothing. */
function notFoundMessage(urn: string): string {
  const hint = shapeHint(urn);
  if (hint) return `No resource found for "${urn}". ${hint}`;
  // THIS BRANCH MAKES NO CLAIM ABOUT THE URN. That is the point, and it took
  // four review rounds to get to (@codex on #764), each finding the same root
  // cause in a new disguise:
  //
  //   1. "the spelling is not the problem"  — ruled out a typo, but shape says
  //      nothing about whether the atoms are spelled right.
  //      `hrn:node:acme.com:hadron-prtal:review` is well-shaped AND a typo.
  //   2. "its grammar is fine"              — the checks are a type-SHAPED
  //      prefix and separator consistency; they validate neither the type word
  //      nor the arity. `hrn:bogus:x`, `hrn:user:alice:extra` reach here.
  //   3. "this is not the : versus :: problem" — the mixed-separator check only
  //      inspects the hierarchy BEFORE the first `::`, so
  //      `hrn:node:acme.com::dev:review` — v1 between org and memory, v2 before
  //      the loc — reaches here and is exactly that problem.
  //
  // Each fix was a narrower claim, and each was still falsifiable by a case the
  // check never examined. Detecting the remaining ones needs per-type arity —
  // i.e. parsing — and parsing is the one thing this route must not do:
  // `parseUrnV2` rejects `::` outright and a legacy ownership chain has no v2
  // form at all, so a parser gate would reject exactly the valid legacy links
  // #694 exists to rescue.
  //
  // So the fallback stops arguing and enumerates. Every cause is listed as
  // POSSIBLE and none is excluded, which is both honest and the only form that
  // a fifth counterexample cannot break. The diagnostic value lives in the two
  // POSITIVE branches above, which fire only when something specific was
  // actually observed.
  //
  // Kind-agnostic on purpose: this route resolves seven kinds, and naming "org,
  // memory or loc" was node-shaped advice for readers holding a
  // `hrn:user:<handle>` or a worker URN, whose parts are different.
  //
  // The existence/access disjunction is unchanged.
  return (
    `No resource found for "${urn}", or you do not have access to it. ` +
    `Possible causes: a typo in the identifier, a resource that was deleted or renamed, ` +
    `one that is not visible to you, or a URN spelling this deployment does not resolve.`
  );
}

/**
 * portal#1949: an App event opens on the App's Activity tab. Missing, malformed and unreadable are one
 * 404 with one message (hrn:node:hadronmemory.com:specs:cor:api:180:01). The resolution names no App, so
 * the App is read from the event stream of the App the URN names, behind the same gate.
 */
async function appEventPath(urn: string, token: string | null | undefined, search: string): Promise<string> {
  const client = gqlClient(token);
  const appRef = appRefOfEventUrn(urn);
  let appId: string | undefined;
  try {
    const { resolveUrn } = await client.request<{ resolveUrn: { kind: string } | null }>(RESOLVE_URN_QUERY, { urn });
    if (appRef && resolveUrn?.kind === 'appevent') {
      const r = await client.request<{ agentTeamEventsPage: { events: { appId: string }[] } }>(EVENT_APP_QUERY, { appRef });
      appId = r.agentTeamEventsPage.events[0]?.appId;
    }
  } catch (err) {
    const code = extractGqlErrorCode(err);
    if (code === 'UNAUTHENTICATED' || code === 'SESSION_EXPIRED') {
      redirect(303, `/signin?redirect=${encodeURIComponent(withQuery(`/app/u/${encodeUrnPathSegment(urn)}`, search))}`);
    }
    if (!['APP_NOT_FOUND', 'NOT_FOUND', 'FORBIDDEN', 'PERMISSION_DENIED', 'BAD_USER_INPUT'].includes(code ?? '')) throw err;
  }
  if (!appId) throw error(404, EVENT_NOT_FOUND);
  const params = new URLSearchParams(search);
  params.delete('kind');
  params.delete('evBefore');
  params.delete('evAfter');
  params.set('tab', 'events');
  params.set('event', urn);
  return `/app/apps/${encodeURIComponent(appId)}?${params}`;
}

/** #1914: the App-scoped page of a resolved task, or the existence-hiding 404 when the caller cannot read it. */
async function taskPath(id: string, token: string | null | undefined, urn: string): Promise<string> {
  let agentTask: { id: string; appId: string; handle: string | null } | null;
  try {
    ({ agentTask } = await gqlClient(token).request<{
      agentTask: { id: string; appId: string; handle: string | null } | null;
    }>(AGENT_TASK_REF_QUERY, { ref: id }));
  } catch (err) {
    // Only the refusals that mean "you cannot read it" are the 404; anything else stays a 500.
    const code =
      err instanceof ClientError ? (err.response?.errors?.[0]?.extensions as { code?: string } | undefined)?.code : undefined;
    if (code === 'NOT_FOUND' || code === 'FORBIDDEN' || code === 'PERMISSION_DENIED') throw error(404, notFoundMessage(urn));
    throw err;
  }
  if (!agentTask) throw error(404, notFoundMessage(urn));
  return taskHref(`/app/apps/${agentTask.appId}`, agentTask);
}

/** Map a resolved URN to its canonical PK-based portal path. */
function canonicalPath(r: UrnResolution): string | null {
  switch (r.kind) {
    case 'memory':
      return `/app/memories/${r.id}`;
    case 'node':
    case 'eventcode':
      // memoryId is always set for nodes by the server resolver. An action's
      // `id` is its `register:<code>` node and `memoryId` the Agent's system
      // memory (hadron-server#2610), so it opens that node's page — the same
      // page as a node, with no finer page of its own (#1360).
      return r.memoryId ? `/app/memories/${r.memoryId}/nodes/${r.id}` : null;
    case 'org':
      return `/app/orgs/${r.id}`;
    case 'agent':
      return `/app/agents/${r.id}`;
    case 'user':
      // #533: public profile page, PK-scoped like the other canonical pages.
      return `/app/user/${r.id}`;
    case 'app':
      // #648: canonical org-optional detail resolves both org-owned and
      // user-owned (org-less) apps, so a copied /app/u/<app-urn> link works for
      // a personal app too.
      return `/app/apps/${r.id}`;
    case 'worker':
      // #735/#991. Deliberately its OWN page rather than a redirect to the
      // App's Staff tab: the reader arriving from a signed GitHub issue is
      // asking "who is this", and a staff roster answers "which team" — so a
      // redirect would be both churn and the wrong answer (#737).
      //
      // Needs no id beyond `r.id`: `UrnResolution` carries no `appId`, but the
      // worker page reads `Worker.app` directly, so there is nothing to be
      // missing here.
      return `/app/workers/${r.id}`;
    default:
      return null;
  }
}
