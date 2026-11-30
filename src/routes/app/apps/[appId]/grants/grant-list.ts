import { isActionDefinition, type GrantActionDefinition } from "$lib/grants/actions";
import { grantActorRefs } from "$lib/grants/approval";
import { readSubjectRefPlan, readTarget } from "$lib/grants/read-targets";
import {
  grantHolderKey,
  grantNodeRef,
  type Grant,
  type Holder,
  type GrantListPayload,
} from "$lib/grants/types";
export type GrantReadScope = {
  appId: string;
  viewerId: string;
  routeRef: string;
  offset: number;
  // #2688: tells a memory.read grant's organization form from a single named
  // memory. An App's organization never changes, so the loader's value stays
  // valid for the whole session.
  organizationId: string | null;
};
export const GRANT_READ_TIMEOUT_MS = 10_000;
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === "string";
const nullableText = (v: unknown) => v === null || text(v);
const nullableInt = (v: unknown) => v === null || Number.isSafeInteger(v);
function holder(raw: unknown): Holder | null {
  if (
    !object(raw) ||
    !text(raw.id) ||
    !text(raw.name) ||
    !(raw.urn === undefined || nullableText(raw.urn))
  )
    return null;
  return {
    id: raw.id,
    name: raw.name,
    ...(raw.urn === undefined ? {} : { urn: raw.urn as string | null }),
  };
}
export function parseGrantList(
  raw: unknown,
  scope: GrantReadScope,
): GrantListPayload | null {
  if (
    !object(raw) ||
    raw.appId !== scope.appId ||
    raw.viewerId !== scope.viewerId ||
    raw.offset !== scope.offset ||
    !object(raw.grants) ||
    !object(raw.holders) ||
    !object(raw.nodes)
  )
    return null;
  if (
    !Array.isArray(raw.grants.items) ||
    raw.grants.items.length > 20 ||
    !Number.isSafeInteger(raw.grants.total) ||
    (raw.grants.total as number) < 0
  )
    return null;
  const actionDefinitions = raw.actionDefinitions;
  if (!Array.isArray(actionDefinitions) || !actionDefinitions.every(isActionDefinition) ||
      typeof raw.actionDefinitionsFailed !== "boolean") return null;
  // A const keeps the guards' narrowing inside the per-row closure below; the
  // parameter's own narrowing does not cross into it.
  const rawNodes = raw.nodes;
  // The same plan the server side resolved under: refs it asked about must be
  // answered (null is an answer); refs it skipped for the read budget are
  // unknown here too and render as themselves, never refuse the payload.
  const plan = readSubjectRefPlan(
    raw.grants.items as unknown as Grant[],
    actionDefinitions as GrantActionDefinition[],
    scope.organizationId,
  );
  const items: Grant[] = [];
  const holders: Record<string, Holder> = Object.create(null);
  const nodes: Record<string, Holder | null> = Object.create(null);
  const ids = new Set<string>();
  for (const g of raw.grants.items) {
    if (
      !object(g) ||
      !["id", "appId", "action", "holderId", "reason", "createdAt"].every((k) =>
        text(g[k]),
      ) ||
      !g.id ||
      g.appId !== scope.appId ||
      !["USER", "WORKER", "AGENT", "APP"].includes(String(g.holderKind)) ||
      ![
        "startsAt",
        "expiresAt",
        "activatedAt",
        "revokedAt",
        "holderDepartedAt",
      ].every((k) => nullableText(g[k])) ||
      !nullableInt(g.maxUses) ||
      !Number.isSafeInteger(g.useCount) ||
      typeof g.allows !== "boolean" ||
      !Object.hasOwn(g, "values") ||
      g.values === undefined ||
      ids.has(g.id as string)
    )
      return null;
    const grant = g as unknown as Grant;
    ids.add(grant.id);
    const key = grantHolderKey(grant);
    const h = holder(raw.holders[key]);
    if (!h) return null;
    holders[key] = h;
    // One resolved subject entry per named target the plan asked about — a
    // node ref, or each memory a memory.read grant names (#2688). The
    // organization form names no node.
    const subject = (ref: string): boolean => {
      if (plan.skipped.has(ref)) {
        // Beyond the read cap: the server never fetched this id, and the row
        // still knows it — answer with itself rather than null, so it renders
        // as its own id instead of the stronger "Memory unavailable".
        nodes[ref] = nodes[ref] ?? { id: ref, name: ref };
        return true;
      }
      if (!Object.hasOwn(rawNodes, ref)) return false;
      if (rawNodes[ref] === null) {
        nodes[ref] = null;
        return true;
      }
      const n = holder(rawNodes[ref]);
      if (!n) return false;
      nodes[ref] = n;
      return true;
    };
    const ref = grantNodeRef(grant, actionDefinitions as GrantActionDefinition[]);
    if (ref !== null && !subject(ref)) return null;
    const target = readTarget(grant, scope.organizationId);
    if (target?.kind === "memories")
      for (const id of target.ids) if (!subject(id)) return null;
    items.push(grant);
  }
  // Count and rows are separate server reads: a concurrent change may make the
  // reported total lag the rows. Do not turn that legal payload into absence.
  const actors: Record<string, Holder> = Object.create(null);
  if (raw.actors !== undefined) {
    if (!object(raw.actors) || Object.keys(raw.actors).length > 100)
      return null;
    const expectedActors = new Set(
      items.flatMap(grantActorRefs).map((a) => a.kind + ":" + a.id),
    );
    for (const [key, value] of Object.entries(raw.actors)) {
      const actor = holder(value);
      if (
        !actor ||
        !expectedActors.has(key) ||
        !["USER:", "WORKER:", "AGENT:"].some((prefix) => key === prefix + actor.id)
      )
        return null;
      actors[key] = actor;
    }
  }
  for (const g of items) {
    for (const field of [
      "requestedByUserId",
      "requestedByWorkerId",
      "requestedByAgentId",
      "issuerUserId",
      "verifiedBy",
      "revokedByUserId",
    ] as const) {
      if (g[field] !== undefined && !nullableText(g[field])) return null;
    }
  }
  return {
    actors,
    actionDefinitions: actionDefinitions as GrantActionDefinition[],
    actionDefinitionsFailed: raw.actionDefinitionsFailed as boolean,
    appId: scope.appId,
    viewerId: scope.viewerId,
    offset: scope.offset,
    grants: { items, total: raw.grants.total as number },
    holders,
    nodes,
  };
}
/** Never rejects. Timeout/abort cover both fetch and JSON parsing. */
export async function readGrantList(
  scope: GrantReadScope,
  signal?: AbortSignal,
): Promise<GrantListPayload | null> {
  if (signal?.aborted) return null;
  const controller = new AbortController();
  let cancel!: () => void;
  const failure = new Promise<null>((resolve) => {
    cancel = () => {
      controller.abort();
      resolve(null);
    };
  });
  const timer = setTimeout(cancel, GRANT_READ_TIMEOUT_MS);
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    return await Promise.race([
      failure,
      (async () => {
        try {
          const response = await fetch(
            `/app/apps/${encodeURIComponent(scope.routeRef)}/grants/list?offset=${scope.offset}`,
            {
              headers: { accept: "application/json" },
              credentials: "same-origin",
              cache: "no-store",
              signal: controller.signal,
            },
          );
          if (!response.ok) return null;
          const body = await response.json();
          return controller.signal.aborted ? null : parseGrantList(body, scope);
        } catch {
          return null;
        }
      })(),
    ]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
    controller.abort();
  }
}
