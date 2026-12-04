/**
 * hadron-portal#2837: the portal's reading of `validateMemory` for the Info tab's report,
 * and of `checkNodeSchema` for the node page's schema check (#2891). Pure: no fetching, no DOM.
 *
 * hrn:node:hadronmemory.com:specs:cor:api:280:01 binds both: health is the server's `ok` and never a row count,
 * a skipped check is always shown, informational declarations are shown apart
 * from problems and never hidden, and a capped list says so against the true totals.
 *
 * Neither surface gates itself: the server serves validateMemory to anyone who
 * may read the memory's nodes, and answers everyone else MEMORY_NOT_FOUND.
 */
import { t } from '$lib/i18n/t';
import { extractGqlError, extractGqlErrorCode } from '$lib/gql-error';
import type { ValidateMemoryResult } from '$lib/vector-health';

/** The server's maximum `limit`; it clamps anything larger. */
export const VALIDATION_LIMIT = 1000;

/** The one informational kind today (hrn:node:hadronmemory.com:specs:cor:api:280:01); every other kind is a problem. */
const DECLARATION_KINDS: readonly string[] = ['INDEX_TRUNCATED'];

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

/** `checkNodeSchema`'s answer, as far as the portal reads it (hadron-server#5736). */
export interface NodeSchemaVerdict {
  nodeId: string;
  status: string;
  violation: string | null;
  notApplicableReason: string | null;
}

export type NodeConformance =
  | { status: 'conforms' }
  | { status: 'violates'; violation: string }
  | { status: 'not-run'; said: string };

/**
 * Gated on `status` (hrn:node:hadronmemory.com:specs:cor:api:280:01): only CONFORMS reads as
 * clean. Null for an answer this build cannot read, which is not a result either.
 */
export function nodeConformanceView(v: NodeSchemaVerdict): NodeConformance | null {
  if (v.status === 'CONFORMS') return { status: 'conforms' };
  if (v.status === 'VIOLATES') return v.violation ? { status: 'violates', violation: v.violation } : null;
  if (v.status !== 'NOT_APPLICABLE') return null;
  if (v.notApplicableReason === 'NO_MEMORY_SCHEMA') {
    return { status: 'not-run', said: t('node.schema.no-memory-schema', 'The schema check did not run: this memory has no schema.') };
  }
  if (v.notApplicableReason === 'NO_OBJECT_TYPE') {
    return { status: 'not-run', said: t('node.schema.no-object-type', 'The schema check did not run: this node has no object type.') };
  }
  return null;
}

const REFUSAL_STATUS: Record<string, number> = { BAD_USER_INPUT: 400, UNAUTHENTICATED: 401, FORBIDDEN: 403, MEMORY_NOT_FOUND: 404, NODE_NOT_FOUND: 404 };

/**
 * A failed `validateMemory` or `checkNodeSchema` as an action answers it. A refusal is
 * the server's own sentence: it answers an unreadable target exactly as a missing one,
 * so passing it on adds no oracle. Anything else gets fixed copy.
 */
export function validationFailure(e: unknown, fallback: string): { status: number; text: string } {
  return {
    status: REFUSAL_STATUS[extractGqlErrorCode(e) ?? ''] ?? 500,
    text: extractGqlError(e, fallback, ['BAD_USER_INPUT', 'MEMORY_NOT_FOUND', 'NODE_NOT_FOUND'], { transport: 'fallback' }),
  };
}
