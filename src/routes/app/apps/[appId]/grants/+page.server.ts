import { readGrantActions } from "$lib/server/grant-actions";
import { grantableAction } from "$lib/grants/actions";
import { readableMemoryId } from "$lib/grants/read-targets";
import { error, fail, isHttpError, isRedirect, redirect } from "@sveltejs/kit";
import { ClientError } from "graphql-request";
import { gqlClient } from "$lib/server/api";
import { classifyGqlError, extractGqlErrorCode } from "$lib/server/gqlError";
import { deploymentOffersSigning } from "$lib/server/signing-capability";
import { loadNodeMemories } from "$lib/server/node-memories";
import {
  CREATE_GRANT,
  REVOKE_GRANT,
  REQUEST_GRANT_SIGNATURE,
  REQUEST_GRANT_SELECTION_SIGNATURE,
  READ_GRANT_SIGNING_SELECTION,
  WITHDRAW_GRANT_SIGNING_SELECTION,
  GRANTS_PAGE,
  grantChoices,
  grantOffset,
  readGrantPage,
  requireGrantManager,
} from "$lib/server/app-grants";
import {
  grantAskValuesError,
  GRANT_VALUES_MAX_IDS,
  grantError,
  GRANT_REASON_MAX,
  grantReasonLimitMessage,
  type Grant,
} from "$lib/grants/types";
import { t } from "$lib/i18n/t";
import { parseSelectionState, selectionRefusalCodes, withdrawRefusalCodes } from "$lib/grants/selection";
import { ceremonyOrigin, pinCeremonyUrl } from "$lib/ceremony-origin";
import type { Actions, PageServerLoad } from "./$types";
export const load: PageServerLoad = async ({ params, locals, url }) => {
  const offset = grantOffset(url);
  try {
    const client = gqlClient(locals.token);
    const app = await requireGrantManager(client, params.appId);
    const signing =
      !locals.impersonation && (await deploymentOffersSigning(locals.token));
    const memories = signing
      ? loadNodeMemories(client, "app-grants")
      : Promise.resolve({ kind: "ok" as const, value: [] });
    const [page, choices] = await Promise.all([
      readGrantPage(client, app, offset),
      signing
        ? grantChoices(client, app.id).then(
            (v) => ({ ...v, failed: false }),
            () => ({ workers: [], agents: [], failed: true }),
          )
        : Promise.resolve({ workers: [], agents: [], failed: false }),
    ]);
    return {
      routeRef: params.appId,
      app,
      signing,
      impersonating: !!locals.impersonation,
      ...page,
      viewerId: locals.user?.id ?? null,
      choices,
      memories,
      offset,
    };
  } catch (e) {
    if (isHttpError(e)) throw e;
    throw error(
      extractGqlErrorCode(e) === "GRANT_NOT_MANAGER" ? 403 : 503,
      grantError(extractGqlErrorCode(e)),
    );
  }
};
async function manage(event: Parameters<NonNullable<Actions[string]>>[0]) {
  if (event.locals.impersonation)
    throw error(403, grantError("GRANT_NOT_MANAGER"));
  return requireGrantManager(gqlClient(event.locals.token), event.params.appId);
}
function refused(e: unknown) {
  return fail(isHttpError(e) ? e.status : 400, {
    error: isHttpError(e)
      ? grantError(e.status === 403 ? "GRANT_NOT_MANAGER" : null)
      : grantError(extractGqlErrorCode(e)),
  });
}
/** The server's own message for a refusal the contract names; anything else is the page's generic text. */
function selectionFailure(e: unknown, known: readonly string[]): [number, string] {
  if (isHttpError(e)) return [e.status, grantError(e.status === 403 ? "GRANT_NOT_MANAGER" : null)];
  const code = extractGqlErrorCode(e);
  if (e instanceof ClientError && known.includes(code ?? "")) {
    const entry = e.response.errors?.find((r) => r.extensions?.code === code);
    if (typeof entry?.message === "string") return [400, entry.message];
  }
  return [503, grantError(null)];
}
/** The terms every grant door shares: the reason cap in code points, UTC date
 * shapes, their order, and the use limit. Returns the CreateGrantInput term
 * fields, or the refusal message that names what to check. */
function grantTerms(
  reason: string,
  starts: string,
  expires: string,
  uses: string,
):
  | { reason: string; startsAt?: string; expiresAt?: string; maxUses?: number }
  | { message: string } {
  const utc = (raw: string) => {
    if (!raw) return null;
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(raw)) return null;
    const date = new Date(`${raw}Z`);
    return Number.isFinite(date.getTime()) &&
      date.toISOString().slice(0, raw.length) === raw
      ? date
      : null;
  };
  const startDate = utc(starts),
    expiryDate = utc(expires);
  if ([...reason].length > GRANT_REASON_MAX)
    return { message: grantReasonLimitMessage() };
  if (
    !reason ||
    (starts && !startDate) ||
    (expires && !expiryDate) ||
    (startDate && expiryDate && expiryDate <= startDate) ||
    (uses &&
      (!/^\d+$/.test(uses) || Number(uses) < 1 || Number(uses) > 2147483647))
  )
    return { message: grantError("GRANT_TERMS_INVALID") };
  return {
    reason,
    ...(startDate ? { startsAt: startDate.toISOString() } : {}),
    ...(expiryDate ? { expiresAt: expiryDate.toISOString() } : {}),
    ...(uses ? { maxUses: Number(uses) } : {}),
  };
}
export const actions: Actions = {
  approve: async (event) => {
    if (!event.locals.token || !event.locals.user?.id) redirect(303, "/signin");
    let appId = event.params.appId;
    // The grant under the door, once the page read names it — the catch needs
    // it to scope the fixed FORBIDDEN copy, so it lives outside the try.
    let target: Grant | undefined;
    const approvalRefused = (status: number, message: string) =>
      fail(status, { error: message, operation: "approve" as const, appId });
    try {
      const app = await manage(event);
      appId = app.id;
      if (!(await deploymentOffersSigning(event.locals.token)))
        return approvalRefused(
          403,
          t(
            "grants.approve.unavailable",
            "Approval is unavailable on this deployment.",
          ),
        );
      const ref = String((await event.request.formData()).get("ref") ?? "");
      if (!ref) return approvalRefused(400, grantError("GRANT_NOT_FOUND"));
      const client = gqlClient(event.locals.token);
      const page = await client.request<{
        appGrants: { items: Grant[]; total: number };
      }>(GRANTS_PAGE, {
        appRef: app.id,
        limit: 20,
        offset: grantOffset(event.url),
      });
      target = page.appGrants.items.find(
        (g) => g.id === ref && g.appId === app.id,
      );
      if (!target)
        return approvalRefused(
          409,
          t(
            "grants.row-moved",
            "This grant is not on the current page. Refresh before trying again.",
          ),
        );
      // Only the server judges pending/expiry and whether terms are representable.
      const result = await client.request<{
        requestGrantSignature: { ceremonyUrl: string };
      }>(REQUEST_GRANT_SIGNATURE, { grantRef: ref });
      // portal#2417: follow the link only on the server's public origin. An unconfigured
      // origin or any other host is refused exactly like a missing link: never a redirect.
      const ceremonyUrl = pinCeremonyUrl(
        result.requestGrantSignature?.ceremonyUrl,
        ceremonyOrigin(),
      );
      if (!ceremonyUrl) return approvalRefused(503, grantError(null));
      redirect(303, ceremonyUrl);
    } catch (e) {
      // Kit redirects are control flow, not failures to redact.
      if (isRedirect(e)) throw e;
      const code = extractGqlErrorCode(e);
      // #2688 item 2: a signer outside the form's rule gets FORBIDDEN. Shown
      // as fixed "you can't sign this" copy at the door, never as an error
      // page and never as the server's bare denial word. Scoped to the
      // memory.read grants this contract is about — another action's
      // FORBIDDEN keeps the generic mapping, exactly as before this change.
      if (code === "FORBIDDEN" && target?.action === "memory.read")
        return approvalRefused(
          400,
          t("grants.approve.forbidden", "You can’t sign this."),
        );
      if (
        e instanceof ClientError &&
        [
          "GRANT_NOT_PENDING",
          "GRANT_EXPIRED",
          "GRANT_TERMS_UNREPRESENTABLE",
        ].includes(code ?? "")
      ) {
        const entry = e.response.errors?.find(
          (r) => r.extensions?.code === code,
        );
        if (typeof entry?.message === "string")
          return approvalRefused(400, entry.message);
      }
      return approvalRefused(
        isHttpError(e) ? e.status : 503,
        grantError(
          isHttpError(e) && e.status === 403 ? "GRANT_NOT_MANAGER" : null,
        ),
      );
    }
  },
  // portal#2638: one request for a whole selection. The server owns every judgement (the cap, pending,
  // expiry, one App, what is representable); the page sends the refs as given, states no number, and
  // hands on the server's own link only when it is on the server's origin and under its selection path.
  // The id comes back with the link so the person can withdraw while the selection is open.
  signSelection: async (event) => {
    const answer = (status: number, message: string) =>
      fail(status, { error: message, operation: "signSelection" as const, appId: event.params.appId });
    try {
      if (!event.locals.token || !event.locals.user?.id) redirect(303, "/signin");
      const app = await manage(event);
      if (!(await deploymentOffersSigning(event.locals.token)))
        return answer(403, t("grants.approve.unavailable", "Approval is unavailable on this deployment."));
      const refs = (await event.request.formData()).getAll("ref").map(String);
      const result = await gqlClient(event.locals.token).request<{
        requestGrantSelectionSignature: { id: string; ceremonyUrl: string; expiresAt: string };
      }>(REQUEST_GRANT_SELECTION_SIGNATURE, { grantRefs: refs });
      const selection = result.requestGrantSelectionSignature;
      const ceremonyUrl = pinCeremonyUrl(selection?.ceremonyUrl, ceremonyOrigin(), "/grant-selection-signing/");
      if (!ceremonyUrl || typeof selection.id !== "string") return answer(503, grantError(null));
      return {
        operation: "signSelection" as const,
        appId: app.id,
        selection: { id: selection.id, ceremonyUrl, expiresAt: selection.expiresAt, refs },
      };
    } catch (e) {
      if (isRedirect(e)) throw e;
      return answer(...selectionFailure(e, selectionRefusalCodes));
    }
  },
  // portal#2650: the selection's own state, so the panel does not infer an end from the grant list alone.
  // A refusal or a null answer is "no state": the page then claims no end.
  readSelection: async (event) => {
    try {
      if (!event.locals.token || !event.locals.user?.id) redirect(303, "/signin");
      const app = await manage(event);
      const id = String((await event.request.formData()).get("id") ?? "");
      if (!id) return fail(400, { error: grantError("GRANT_NOT_FOUND"), operation: "readSelection" as const, appId: event.params.appId });
      const { grantSigningSelection } = await gqlClient(event.locals.token).request<{
        grantSigningSelection: { id: string; state: string } | null;
      }>(READ_GRANT_SIGNING_SELECTION, { id });
      const state = grantSigningSelection && grantSigningSelection.id === id ? parseSelectionState(grantSigningSelection.state) : null;
      return { operation: "readSelection" as const, appId: app.id, id, state };
    } catch (e) {
      // The manager gate's own 403/404 is the answer the page and the sibling actions give this caller: never "no state".
      if (isRedirect(e) || isHttpError(e)) throw e;
      // portal#2658: a read that did not answer is still "no state" to the page, but not silent here. The error's
      // class only: its message, query and variables can carry a ref or a refusal's text.
      console.warn(`[grants] readSelection failed: ${e instanceof Error ? e.constructor.name : typeof e}`);
      // No server text is passed on: a read that did not answer is "no state", and the page claims nothing.
      return { operation: "readSelection" as const, appId: event.params.appId, id: null, state: null };
    }
  },
  withdrawSelection: async (event) => {
    const answer = (status: number, message: string) =>
      fail(status, { error: message, operation: "withdrawSelection" as const, appId: event.params.appId });
    try {
      if (!event.locals.token || !event.locals.user?.id) redirect(303, "/signin");
      const app = await manage(event);
      const id = String((await event.request.formData()).get("id") ?? "");
      if (!id) return answer(400, grantError("GRANT_NOT_FOUND"));
      await gqlClient(event.locals.token).request(WITHDRAW_GRANT_SIGNING_SELECTION, { id });
      return { operation: "withdrawSelection" as const, appId: app.id, withdrawn: id };
    } catch (e) {
      if (isRedirect(e)) throw e;
      return answer(...selectionFailure(e, withdrawRefusalCodes));
    }
  },
  revoke: async (event) => {
    try {
      const app = await manage(event);
      const fd = await event.request.formData();
      const ref = String(fd.get("ref") ?? "");
      if (!ref) return fail(400, { error: grantError("GRANT_NOT_FOUND") });
      const client = gqlClient(event.locals.token);
      const page = await client.request<{ appGrants: { items: Grant[] } }>(
        GRANTS_PAGE,
        { appRef: app.id, limit: 20, offset: grantOffset(event.url) },
      );
      const previous = page.appGrants.items.find((g) => g.id === ref);
      if (!previous)
        return fail(409, {
          error: t(
            "grants.row-moved",
            "This grant is not on the current page. Refresh before trying again.",
          ),
        });
      const { revokeGrant } = await client.request<{ revokeGrant: Grant }>(
        REVOKE_GRANT,
        { ref },
      );
      // Present the exact returned row, even when revocation was already stamped.
      return {
        grant: revokeGrant,
        appId: app.id,
        operation: "revoke" as const,
        alreadyRevoked: previous.revokedAt !== null,
      };
    } catch (e) {
      return refused(e);
    }
  },
  create: async (event) => {
    const bad = (status: number, error: string) =>
      fail(status, {
        error,
        operation: "create" as const,
        appId: event.params.appId,
      });
    // Same rule as approve/askRead: an expired session signs in again rather
    // than reading a refusal (the catch below would swallow the redirect).
    if (!event.locals.token || !event.locals.user?.id) redirect(303, "/signin");
    try {
      const app = await manage(event);
      if (!(await deploymentOffersSigning(event.locals.token)))
        return bad(
          403,
          t(
            "grants.signing.off",
            "Creating a grant is unavailable on this deployment.",
          ),
        );
      const fd = await event.request.formData();
      const text = (key: string) => String(fd.get(key) ?? "").trim();
      const holder = text("holder"),
        action = text("action"),
        reason = text("reason");
      let choices: Awaited<ReturnType<typeof grantChoices>>;
      try {
        choices = await grantChoices(gqlClient(event.locals.token), app.id);
      } catch (e) {
        // 503 only for an outage (transport, INTERNAL_SERVER_ERROR, or the
        // read's own withheld-list 503). A typed refusal keeps its mapping.
        const outage = isHttpError(e)
          ? e.status === 503
          : ["transport", "internal"].includes(classifyGqlError(e).kind);
        if (!outage) throw e;
        return bad(
          503,
          t(
            "grants.choices.unavailable-create",
            "The holder choices could not be loaded. Try again.",
          ),
        );
      }
      const allowed = [
        ...choices.workers.map((w) => `WORKER:${w.id}`),
        ...choices.agents.map((a) => `AGENT:${a.id}`),
      ];
      if (!allowed.includes(holder))
        return bad(400, grantError("GRANT_HOLDER_NOT_ALLOWED"));
      const definitions = await readGrantActions(gqlClient(event.locals.token), app.id);
      const definition = definitions.find((a) => a.name === action);
      if (!definition || !grantableAction(definition))
        return bad(400, grantError("GRANT_ACTION_UNKNOWN"));
      const values = Object.fromEntries(definition.parameters.map((p) => [p.name, text("parameter:" + p.name)]));
      // The id shape shared with the read-back path (read-targets.ts), so the
      // door and the row renderer cannot drift apart on what counts.
      if (Object.values(values).some((id) => !readableMemoryId(id)))
        return bad(400, grantError("GRANT_VALUES_INVALID"));
      const starts = text("startsAt"),
        expires = text("expiresAt"),
        uses = text("maxUses");
      const terms = grantTerms(reason, starts, expires, uses);
      if ("message" in terms) return bad(400, terms.message);
      const colon = holder.indexOf(":");
      // The input-key gate reads the call site, not the program: an explicit
      // key list keeps CREATE_GRANT's input readable where `...terms` (whose
      // own keys are conditional spreads inside grantTerms) was a skip. A key
      // whose value is undefined serializes exactly like an absent key, so the
      // wire payload is unchanged.
      const input = {
        appRef: app.id,
        holderKind: holder.slice(0, colon),
        holderRef: holder.slice(colon + 1),
        action,
        values,
        reason: terms.reason,
        startsAt: terms.startsAt,
        expiresAt: terms.expiresAt,
        maxUses: terms.maxUses,
      };
      const { createGrant } = await gqlClient(event.locals.token).request<{
        createGrant: Grant;
      }>(CREATE_GRANT, { input });
      return {
        grant: createGrant,
        appId: app.id,
        operation: "create" as const,
      };
    } catch (e) {
      return bad(
        isHttpError(e) ? e.status : 400,
        isHttpError(e)
          ? grantError(e.status === 403 ? "GRANT_NOT_MANAGER" : null)
          : grantError(extractGqlErrorCode(e)),
      );
    }
  },
  // #2688: asking for a memory.read grant the App itself holds. Form (a) names
  // the App's own organization; form (b) names picked memories. The holder is
  // never a choice — the contract allows only the App — and the server judges
  // every named target, so one refusal message covers them all.
  askRead: async (event) => {
    const bad = (status: number, error: string) =>
      fail(status, {
        error,
        operation: "askRead" as const,
        appId: event.params.appId,
      });
    // An expired session is a sign-in redirect, not this door's refusal copy —
    // and the catch below would flatten a redirect into a form error, so like
    // `approve` the guard sits before it.
    if (!event.locals.token || !event.locals.user?.id) redirect(303, "/signin");
    try {
      const app = await manage(event);
      if (!(await deploymentOffersSigning(event.locals.token)))
        return bad(
          403,
          t(
            "grants.signing.off",
            "Creating a grant is unavailable on this deployment.",
          ),
        );
      const fd = await event.request.formData();
      const text = (key: string) => String(fd.get(key) ?? "").trim();
      const choice = text("form");
      let memory: string | string[];
      if (choice === "org") {
        // A personal App has no organization, so it cannot hold form (a).
        if (!app.organizationId)
          return bad(400, grantAskValuesError());
        memory = app.organizationId;
      } else if (choice === "memories") {
        const ids = fd.getAll("memoryId").map((v) => String(v).trim());
        if (
          ids.length === 0 ||
          new Set(ids).size !== ids.length ||
          // hrn:node:hadronmemory.com:specs:cor:acl:140:01: a list parameter holds at most 100 distinct ids.
          ids.length > GRANT_VALUES_MAX_IDS ||
          // The id shape shared with the create door and the read-back path.
          ids.some((id) => !readableMemoryId(id))
        )
          return bad(400, grantAskValuesError());
        memory = ids;
      } else return bad(400, grantAskValuesError());
      const terms = grantTerms(
        text("reason"),
        text("startsAt"),
        text("expiresAt"),
        text("maxUses"),
      );
      if ("message" in terms) return bad(400, terms.message);
      const { createGrant } = await gqlClient(event.locals.token).request<{
        createGrant: Grant;
      }>(CREATE_GRANT, {
        input: {
          appRef: app.id,
          holderKind: "APP",
          holderRef: app.id,
          action: "memory.read",
          values: { memory },
          // Explicit keys for the gate, same rationale as the create site
          // above; undefined serializes like absent, so the payload is
          // unchanged.
          reason: terms.reason,
          startsAt: terms.startsAt,
          expiresAt: terms.expiresAt,
          maxUses: terms.maxUses,
        },
      });
      return {
        grant: createGrant,
        appId: app.id,
        operation: "askRead" as const,
      };
    } catch (e) {
      // Every bad target is the one values message; the shared refusals keep
      // their shared copy (one manager message on every door).
      const code = extractGqlErrorCode(e);
      return bad(
        isHttpError(e) ? e.status : 400,
        isHttpError(e)
          ? grantError(e.status === 403 ? "GRANT_NOT_MANAGER" : null)
          : code === "GRANT_VALUES_INVALID"
            ? grantAskValuesError()
            : grantError(code),
      );
    }
  },
};
