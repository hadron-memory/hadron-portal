/**
 * portal#2859 (hadron-server#5661, #5952; hrn:node:hadronmemory.com:specs:cor:dmo:050:02) — what a plain member of an
 * App sees. The server answers `null` for every `App` field outside the member projection, and `null` means
 * WITHHELD from this caller: never `false`, `0`, `[]`, "OFF", "DENY", "USER_ID", "no memories" and not "—" (which reads
 * as empty). See also `lib/withheld.ts`, the same rule for rosters and counts.
 */
import { t } from '$lib/i18n/t';

/** The 12 fields hadron-server#5661 made nullable; any one answering `null` means the caller holds the member projection. */
export const MEMBER_PROJECTION_FIELDS = [
  'availableMemberRoles', 'agentTools', 'createUserPermission', 'identifyUserMethod', 'sessionTimeoutSeconds',
  'sessionDormancyDays', 'agentSessionsExpire', 'anonymousTtlDays', 'trainingMode', 'surfaces', 'sweepMode', 'attachedMemories',
] as const;

/**
 * Does the caller hold the member projection of this App? True when any projection field is an explicit `null`.
 * `undefined` (a query that never selected the field) is NOT withheld, only an explicit `null` is.
 */
export function hasMemberProjection(app: object | null | undefined): boolean {
  if (!app) return false;
  const row = app as Record<string, unknown>;
  return MEMBER_PROJECTION_FIELDS.some((field) => row[field] === null);
}

/** A withheld value, in words. Never an empty string, a default or a dash. */
export const notShown = (): string => t('app.withheld.not-shown', 'Not shown to you');

/** `value` formatted, or "Not shown to you" when the server withheld it (`null`). `undefined` reads as no value. */
export function orNotShown<T>(value: T | null | undefined, format: (v: T) => string): string {
  return value === null ? notShown() : value === undefined ? '' : format(value);
}
