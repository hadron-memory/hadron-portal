/**
 * hadron-portal#2837: the portal's reading of `validateMemory`, for the Info
 * tab's report and the node page's schema badge. Pure: no fetching, no DOM.
 *
 * hrn:node:hadronmemory.com:specs:cor:api:280:01 binds both: health is the server's `ok` and never a row count,
 * a skipped check is always shown, informational declarations are shown apart
 * from problems and never hidden, and a capped list says so against the true totals.
 */
import { t } from '$lib/i18n/t';
import { canEditMemorySettings, type MemorySettingsManageInput } from '$lib/memory/can-access-settings';
import type { ValidateMemoryResult } from '$lib/vector-health';

/** The server's maximum `limit`; it clamps anything larger. */
export const VALIDATION_LIMIT = 1000;

/** The one informational kind today (cor:api:280:01); every other kind is a problem. */
const DECLARATION_KINDS: readonly string[] = ['INDEX_TRUNCATED'];

/**
 * Who the portal offers validation to: the display mirror of the `updateMemory`
 * gate (memory owner or org ADMIN), as hadron-portal#2837's gate states it. This
 * only hides an affordance; the server decides every call.
 */
export function canValidateMemory(input: MemorySettingsManageInput): boolean {
  return canEditMemorySettings(input);
}

export type ValidationFinding = ValidateMemoryResult['findings'][number];

export interface ValidationReportView {
  ok: boolean;
  nodesChecked: number;
  problems: ValidationFinding[];
  declarations: ValidationFinding[];
  totalProblems: number;
  totalDeclarations: number;
  truncated: boolean;
  skipped: ValidateMemoryResult['skippedChecks'];
}

const isDeclaration = (f: { kind: string }) => DECLARATION_KINDS.includes(f.kind);

export function validationReportView(res: ValidateMemoryResult): ValidationReportView {
  return {
    ok: res.ok === true,
    nodesChecked: res.nodesChecked,
    problems: res.findings.filter((f) => !isDeclaration(f)),
    declarations: res.findings.filter(isDeclaration),
    totalProblems: res.totalFindings,
    totalDeclarations: res.totalInformational,
    truncated: res.truncated,
    skipped: res.skippedChecks,
  };
}

/** A check's reader-facing name. A kind this build does not know keeps the server's name. */
export function validationCheckLabel(kind: string): string {
  switch (kind) {
    case 'BROKEN_REF': return t('validation.check.broken-ref', 'Broken reference');
    case 'SPARSE': return t('validation.check.sparse', 'Sparse node');
    case 'STALE_ABSTRACT': return t('validation.check.stale-abstract', 'Stale abstract');
    case 'EMBED_FAILED': return t('validation.check.embed-failed', 'Failed embedding');
    case 'GIT_MIRROR_FAILED': return t('validation.check.git-mirror-failed', 'Git mirror failure');
    case 'SCHEMA': return t('validation.check.schema', 'Schema violation');
    case 'INDEX_TRUNCATED': return t('validation.check.index-truncated', 'Index truncated');
    default: return kind;
  }
}

export type NodeConformance =
  | { checked: false }
  | {
      checked: true;
      /** This node's SCHEMA findings, as listed. Empty proves nothing when `skipped` or `capped` is set. */
      violations: string[];
      /** The reason the schema check did not run. */
      skipped: string | null;
      /** Set when the cap left problems unlisted and none listed is this node's. */
      capped: { shown: number; total: number } | null;
    };

export function nodeConformanceView(res: ValidateMemoryResult, nodeId: string): NodeConformance {
  const problems = res.findings.filter((f) => !isDeclaration(f));
  const violations = problems.filter((f) => f.kind === 'SCHEMA' && f.nodeId === nodeId).map((f) => f.detail);
  return {
    checked: true,
    violations,
    skipped: res.skippedChecks.find((c) => c.check === 'SCHEMA')?.reason ?? null,
    capped: violations.length === 0 && res.totalFindings > problems.length
      ? { shown: problems.length, total: res.totalFindings }
      : null,
  };
}
