import type { GrantActionDefinition } from "./actions";
import { grantNodeRef, type Grant } from "./types";

/**
 * What a `memory.read` grant names (hadron-portal#2688, hadron-server#5411):
 * form (a) "this organization's knowledge" — the App's own organization id as
 * a single value — or form (b) "these memories" — one memory id or a
 * non-empty list of distinct ids.
 *
 * A single memory id is also a plain string, so the value alone cannot tell
 * the forms apart: the App's organizationId decides. Returns null for any
 * other action or an unrepresentable value, so the row falls back to the
 * existing node and raw-value paths. A grant created outside this portal can
 * carry any string; only ids the create door itself would send are read back
 * (no wildcards, no URNs, no separator-bearing junk), and a list is deduped,
 * so a junk or repeated id renders through the raw-value path instead of
 * costing a node read or duplicating a keyed row.
 */
export type ReadTarget =
  | { kind: "organization" }
  | { kind: "memories"; ids: string[] };

function readableMemoryId(id: string): boolean {
  return (
    !!id && !id.includes(":") && id !== "*" && !/[\s,]/.test(id)
  );
}
function deduped(ids: string[]): string[] {
  return [...new Set(ids)];
}
export function readTarget(
  grant: Grant,
  organizationId: string | null,
): ReadTarget | null {
  if (
    grant.action !== "memory.read" ||
    !grant.values ||
    typeof grant.values !== "object" ||
    Array.isArray(grant.values)
  )
    return null;
  const value = (grant.values as Record<string, unknown>)["memory"];
  if (typeof value === "string") {
    if (!readableMemoryId(value)) return null;
    return value === organizationId
      ? { kind: "organization" }
      : { kind: "memories", ids: [value] };
  }
  if (Array.isArray(value)) {
    const ids = deduped(value.filter((id): id is string => typeof id === "string" && readableMemoryId(id)));
    return ids.length > 0 ? { kind: "memories", ids } : null;
  }
  return null;
}

/**
 * The subject refs one 20-row grants page resolves — a grant's single
 * node-ref, or the memories a `memory.read` grant names — capped so a page
 * never costs more identity reads than the #2073 budget (at most 20 holder
 * and 20 node reads; app-grants.budget.test.ts pins it). A form-(b) grant
 * may name any number of memories, so the cap is a total across the page:
 * ids beyond it land in `skipped`, and both sides of the read — the server's
 * `grantNodes` and the client's `parseGrantList` — compute this same plan
 * over the same rows, so a skipped id renders "unavailable" rather than the
 * payload being refused for an entry the server never fetched.
 */
export const READ_SUBJECT_REF_CAP = 20;
export function readSubjectRefPlan(
  grants: Grant[],
  actionDefinitions: GrantActionDefinition[],
  organizationId: string | null,
): { refs: string[]; skipped: Set<string> } {
  const refs = new Set<string>();
  const skipped = new Set<string>();
  const add = (ref: string) => {
    if (refs.has(ref)) return;
    if (refs.size >= READ_SUBJECT_REF_CAP) {
      skipped.add(ref);
      return;
    }
    refs.add(ref);
  };
  for (const grant of grants.slice(0, READ_SUBJECT_REF_CAP)) {
    const ref = grantNodeRef(grant, actionDefinitions);
    if (ref !== null) add(ref);
    const target = readTarget(grant, organizationId);
    if (target?.kind === "memories") for (const id of target.ids) add(id);
  }
  return { refs: [...refs], skipped };
}
