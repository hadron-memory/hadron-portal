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

/** The id shapes the ask and create doors send — shared so the doors and the
 * read-back path cannot drift apart on what counts as a nameable id. */
export function readableMemoryId(id: string): boolean {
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
 * The subject refs one 20-row grants page resolves, planned under one cap so
 * a page never costs more identity reads than the #2073 budget allows (at
 * most 20 holder and 20 node reads; app-grants.budget.test.ts pins it).
 *
 * A row's node ref and the memories a `memory.read` grant names are different
 * kinds of subject and are read different ways — `node(ref:)` for the first,
 * `memory(ref:)` for the second (a memory id is not a node ref) — so the plan
 * says which is which. Node refs are planned first: a row has at most one, so
 * they can never exceed the row count, while a form-(b) grant may name any
 * number of memories — the other order would let one early row naming many
 * memories starve every later row's node ref into "unavailable" (blind
 * review of b92cced7). Memories fill what is left of the cap; ids beyond it
 * land in `skipped`, and both sides of the read — the server's `grantNodes`
 * and the client's `parseGrantList` — compute this same plan over the same
 * rows, so a skipped id shows itself (the row knows the id) rather than the
 * payload being refused for an entry the server never fetched.
 *
 * `nodeRefs` and `memoryIds` are separate buckets of one result, but `grantNodes`
 * and `parseGrantList` key both kinds into the same `nodes` map. A node ref and
 * a memory id could in principle be the same string; that collision is accepted:
 * they come from different primary-key spaces, so in practice it costs at worst
 * two reads of one map key, and the later read overwrites the earlier answer
 * (a memory read can replace a node's), so the row may show the other entity.
 *
 * The plan is total over any row shape: a row that is not an object is skipped
 * here, and `grantNodeRef` and `readTarget` answer null on any other malformed
 * row rather than throwing — so running the plan before per-row validation
 * cannot turn a malformed payload into a crash.
 */
export const READ_SUBJECT_REF_CAP = 20;
export type SubjectRefPlan = {
  nodeRefs: string[];
  memoryIds: string[];
  skipped: Set<string>;
};
export function readSubjectRefPlan(
  grants: Grant[],
  actionDefinitions: GrantActionDefinition[],
  organizationId: string | null,
): SubjectRefPlan {
  const nodeRefs = new Set<string>();
  const memoryIds = new Set<string>();
  for (const grant of grants.slice(0, READ_SUBJECT_REF_CAP)) {
    // A row that is not an object (null from a broken payload) names nothing;
    // it still holds its slot in the page so both sides plan the same rows.
    if (grant === null || typeof grant !== "object") continue;
    const ref = grantNodeRef(grant, actionDefinitions);
    if (ref !== null) nodeRefs.add(ref);
    const target = readTarget(grant, organizationId);
    if (target?.kind === "memories") for (const id of target.ids) memoryIds.add(id);
  }
  const room = Math.max(0, READ_SUBJECT_REF_CAP - nodeRefs.size);
  return {
    nodeRefs: [...nodeRefs],
    memoryIds: [...memoryIds].slice(0, room),
    skipped: new Set([...memoryIds].slice(room)),
  };
}
