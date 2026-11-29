import { t } from '$lib/i18n/t';

export type InstallGrantReport = {
  written: { requestNodeId: string; grantId: string }[];
  alreadyPending: { requestNodeId: string; grantId: string }[];
  skipped: { requestNodeId: string; reason: string }[];
};
export type InstallAgentResult = { installAgentIntoApp: { grantRequests: InstallGrantReport } };

/** A successful install must never be reported as a failed write if its report is malformed. */
export function readInstallGrantReport(value: unknown): InstallGrantReport | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const r = value as Record<string, unknown>;
  const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
  const text = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
  const written = (v: unknown) => object(v) && text(v.requestNodeId) && text(v.grantId);
  const skipped = (v: unknown) => object(v) && text(v.requestNodeId) && text(v.reason);
  return Array.isArray(r.written) && r.written.every(written) &&
    Array.isArray(r.alreadyPending) && r.alreadyPending.every(written) &&
    Array.isArray(r.skipped) && r.skipped.every(skipped) ? value as InstallGrantReport : undefined;
}

/**
 * Plain wording for the six InstallGrantSkipReason codes (portal#2744, FIT AT0.11498.2). Taken from the SDL
 * descriptions, never worded as a platform rule: four of the six are built-as, not ruled (hrn:node:hadronmemory.com:specs:cor:acl:140:01), and
 * VALUES_INVALID is never the requester's mistake (who fills blank values is still open). The code itself is
 * always shown beside the label; an unknown code gets the generic label and is never dropped or blanked.
 */
export function skipReasonLabel(code: string): string {
  switch (code) {
    case 'NO_ACTION': return t('install.report.reason.no-action', 'The request names no action');
    case 'ACTION_NOT_REGISTERED': return t('install.report.reason.action-not-registered', 'The action it names is not registered');
    case 'VALUES_INVALID': return t('install.report.reason.values-invalid', 'The values do not fit the action’s parameters');
    case 'TERMS_INVALID': return t('install.report.reason.terms-invalid', 'The terms cannot be written as a grant');
    case 'NOT_ALLOWED': return t('install.report.reason.not-allowed', 'The grant writer did not allow it');
    case 'REQUEST_UNREADABLE': return t('install.report.reason.request-unreadable', 'The request is in an encrypted memory and could not be read');
    default: return t('install.report.reason.unknown', 'Reason not recognised by this page');
  }
}

/** The one-line, truthful announcement of an install's report: pending is never called active. */
export function installReportSummary(report: InstallGrantReport): string {
  const { written, alreadyPending, skipped } = report;
  if (written.length + alreadyPending.length + skipped.length === 0) return t('install.report.summary.none', 'Agent installed. No grant requests were reported.');
  return t('install.report.summary', 'Agent installed. Grant requests: {written} written, pending signature; {pending} already pending signature; {skipped} skipped.', { written: written.length, pending: alreadyPending.length, skipped: skipped.length });
}
