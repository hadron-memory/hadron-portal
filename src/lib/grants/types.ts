import { t } from "$lib/i18n/t";
import type { GrantActionDefinition } from "./actions";
export type Grant = {
  id: string;
  appId: string;
  action: string;
  holderKind: "USER" | "WORKER" | "AGENT" | "APP";
  holderId: string;
  values: unknown;
  reason: string;
  startsAt: string | null;
  expiresAt: string | null;
  maxUses: number | null;
  useCount: number;
  createdAt: string;
  activatedAt: string | null;
  revokedAt: string | null;
  holderDepartedAt: string | null;
  allows: boolean;
  requestedByUserId?: string | null;
  requestedByWorkerId?: string | null;
  requestedByAgentId?: string | null;
  issuerUserId?: string | null;
  verifiedBy?: string | null;
  revokedByUserId?: string | null;
};
export type Holder = { id: string; name: string; urn?: string | null };
export function grantError(code: string | null): string {
  switch (code) {
    case "GRANT_NOT_MANAGER":
      return t(
        "grants.error.manager",
        "Only a manager of this App can manage its grants.",
      );
    case "GRANT_NOT_FOUND":
      return t("grants.error.missing", "That grant is unavailable.");
    case "GRANT_HOLDER_NOT_ALLOWED":
      return t(
        "grants.error.holder",
        "Choose a worker of this App or an agent installed in it.",
      );
    case "GRANT_ACTION_UNKNOWN":
      return t(
        "grants.error.action",
        "That action is unavailable. Choose another action.",
      );
    case "GRANT_VALUES_INVALID":
      return t("grants.error.values", "Choose a valid node for this action.");
    case "GRANT_TERMS_INVALID":
      return t("grants.error.terms", "Check the reason, dates and use limit.");
    default:
      return t(
        "grants.error.generic",
        "The grant request could not be completed. Refresh before trying again.",
      );
  }
}

// Only a server-declared single node-ref scope is projected as a node identity.
// Opaque, wildcard and multi-value grants keep their exact values instead.
export function grantNodeRef(
  grant: Grant,
  definitions: GrantActionDefinition[],
): string | null {
  if (
    !grant.values ||
    typeof grant.values !== "object" ||
    Array.isArray(grant.values)
  )
    return null;
  const parameters = definitions.find((a) => a.name === grant.action)?.parameters;
  if (!parameters || parameters.length !== 1 || parameters[0].type !== "node-ref")
    return null;
  const value = (grant.values as Record<string, unknown>)[parameters[0].name];
  return typeof value === "string" &&
    value !== "*" &&
    value.length > 0 &&
    !/[\s,]/.test(value)
    ? value
    : null;
}

export const GRANT_REASON_MAX = 2000;
export function grantReasonLimitMessage(): string {
  return t(
    "grants.reason.limit",
    "Use at most {max} characters for the reason.",
    { max: String(GRANT_REASON_MAX) },
  );
}

// hrn:node:hadronmemory.com:specs:cor:acl:140:01: `CreateGrantInput.values` caps a list parameter at 100 distinct
// strings. The ask form and its action refuse beyond it with the one values
// message below, rather than showing the server's refusal only after submit.
export const GRANT_VALUES_MAX_IDS = 100;

// #2688: one message for every bad target of a memory.read ask. The server
// never says which case applied (hadron-server#5411), and neither does the
// portal: no class list, no naming the memory that failed.
export function grantAskValuesError(): string {
  return t(
    "grants.ask.error.values",
    "One of the memories named is not allowed for this grant.",
  );
}

// Missing USER wording depends on THIS grant's first-end stamp, not another
// grant for the same person. Identity reads may still be deduplicated.
export function grantHolderKey(grant: Grant): string {
  return grant.holderKind === "USER"
    ? `USER:${grant.holderId}:${grant.id}`
    : `${grant.holderKind}:${grant.holderId}`;
}

export type GrantPageSlice = {
  actionDefinitions: GrantActionDefinition[];
  actionDefinitionsFailed: boolean;
  grants: { items: Grant[]; total: number };
  holders: Record<string, Holder>;
  nodes: Record<string, Holder | null>;
  actors?: Record<string, Holder>;
};
export type GrantListPayload = GrantPageSlice & {
  appId: string;
  viewerId: string;
  offset: number;
};
