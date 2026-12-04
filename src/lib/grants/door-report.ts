/**
 * portal#2979: the grant-requests report of the install doors outside installAgentIntoApp. Those can
 * reach several Apps, so every entry carries its appId. The report covers only Apps whose grants the
 * caller may list, so an empty one never means nothing was written.
 */
import { readInstallGrantReport, type InstallGrantReport } from './install-report';

type PerApp<T> = (T & { appId: string })[];
export type DoorReport = {
  written: PerApp<InstallGrantReport['written'][number]>;
  alreadyPending: PerApp<InstallGrantReport['alreadyPending'][number]>;
  skipped: PerApp<InstallGrantReport['skipped'][number]>;
};

export type DoorGrantOutcome =
  | { kind: 'report'; report: DoorReport; apps: Record<string, { name: string; urn: string | null }> }
  /** The write happened; its report did not parse. */
  | { kind: 'unavailable' }
  /** The server predates the successor mutation, so there is no report. */
  | { kind: 'unsupported' };

export function readDoorReport(value: unknown): DoorReport | undefined {
  const report = readInstallGrantReport(value) as DoorReport | undefined;
  if (!report) return undefined;
  const all = [...report.written, ...report.alreadyPending, ...report.skipped];
  return all.every((e) => typeof e.appId === 'string' && e.appId.length > 0) ? report : undefined;
}

export function reportAppIds(report: DoorReport): string[] {
  return [...new Set([...report.written, ...report.alreadyPending, ...report.skipped].map((e) => e.appId))];
}

/** A door that would redirect stays put when there is something the reader would otherwise lose. */
export function mustReadBeforeLeaving(outcome: DoorGrantOutcome): boolean {
  return outcome.kind === 'unavailable' || (outcome.kind === 'report' && reportAppIds(outcome.report).length > 0);
}
