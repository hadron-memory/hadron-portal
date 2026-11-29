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
