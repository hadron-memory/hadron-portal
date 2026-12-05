import { RUN_STATUSES, type AppRun, type AppRunStatus } from './runs';
import { t } from '$lib/i18n/t';
export const RUNS_PAGE_SIZE = 20;
export const RUN_SORTS = ['createdAt', 'startedAt', 'finishedAt', 'duration', 'status'] as const;
export type RunSort = typeof RUN_SORTS[number];
export interface RunsQuery { page: number; statuses: AppRunStatus[]; sort: RunSort; dir: 'asc' | 'desc' }
/**
 * `withheld` (portal#2981): the caller holds the App but the server does not show them its runs (`appRuns` answers a reader
 * outside the organization the same refusal as a missing App). It is not "none" and not a failure, so no count is implied.
 */
export interface RunsSection extends RunsQuery { runs: AppRun[]; total: number; failed: boolean; explicitState: boolean; withheld?: boolean }
export function parseRunsQuery(params: URLSearchParams): RunsQuery {
  const raw = params.get('page') ?? '1';
  const n = /^\d+$/.test(raw) ? Number(raw) : 1;
  const page = Number.isSafeInteger(n) && n > 0 ? Math.min(n, 107374183) : 1;
  const selected = new Set((params.get('status') ?? '').split(','));
  const sort = params.get('sort');
  return { page, statuses: RUN_STATUSES.filter(s => selected.has(s)), sort: RUN_SORTS.includes(sort as RunSort) ? sort as RunSort : 'createdAt', dir: params.get('dir') === 'asc' ? 'asc' : 'desc' };
}
export function runsHref(appRef: string, query: RunsQuery): string {
  const p = new URLSearchParams({ tab: 'runs' });
  if (query.statuses.length) p.set('status', query.statuses.join(','));
  if (query.page > 1) p.set('page', String(query.page));
  p.set('sort', query.sort); p.set('dir', query.dir);
  return `/app/apps/${encodeURIComponent(appRef)}?${p}`;
}
/**
 * #1766 — a GraphQL enum NAME matches `^[A-Za-z_][A-Za-z0-9_]*$` (the spec's
 * Name production; it sets no length bound — the 64-char cap is #1766's own
 * sanity limit against garbage strings). A well-shaped value this build
 * doesn't know (a newer server added a member) passes so it can be RENDERED;
 * anything else (wrong type, empty, not a name, over-long) is malformed and
 * still rejects the row. This is response-shape tolerance only — the URL
 * filter whitelist above stays strict, so the portal never SENDS an unknown
 * enum to GraphQL.
 */
const ENUM_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
function isWellShapedEnumName(v: unknown): v is string {
  return typeof v === 'string' && v.length <= 64 && ENUM_NAME.test(v);
}

/** Refuse malformed retry payloads before any formatter/table receives them. */
export function isRunsSection(value: unknown): value is RunsSection {
  if (!value || typeof value !== 'object') return false;
  const s = value as RunsSection;
  // `runs` first: the withheld clause and the row-count bound below both read `.length`.
  if (!Array.isArray(s.runs)) return false;
  return Number.isSafeInteger(s.page) && s.page >= 1 && Number.isSafeInteger(s.total) && s.total >= 0 && typeof s.failed === 'boolean' && typeof s.explicitState === 'boolean' && (s.withheld === undefined || (typeof s.withheld === 'boolean' && (!s.withheld || (s.total === 0 && s.runs.length === 0 && !s.failed)))) && RUN_SORTS.includes(s.sort) && ['asc', 'desc'].includes(s.dir) && Array.isArray(s.statuses) && s.statuses.every(x => RUN_STATUSES.includes(x)) && s.runs.length <= RUNS_PAGE_SIZE && s.runs.every(isAppRunRow);
}

/**
 * One run row as the runs tables read it. Shared by the per-app page guard above and the org-wide loader,
 * so both refuse the same malformed row (a null `entryNodeUrn` would otherwise throw in `entryNodeLabel`).
 */
export function isAppRunRow(r: unknown): r is AppRun {
  if (!r || typeof r !== 'object') return false;
  const x = r as AppRun;
  return typeof x.id === 'string' && isWellShapedEnumName(x.status) && typeof x.entryNodeUrn === 'string' && isWellShapedEnumName(x.triggerKind) && typeof x.createdAt === 'string' && (x.startedAt === null || typeof x.startedAt === 'string') && (x.finishedAt === null || typeof x.finishedAt === 'string') && (x.failure === null || typeof x.failure === 'object') && (x.eventData === null || typeof x.eventData === 'object');
}

/** The one withheld sentence: the panel's first render, the table's section and the live region all say this. */
export function runsWithheldText(): string {
  return t('runs.withheld', 'Runs are not shown to you.');
}

/** The Sort select's label for a served sort (the same `runs.*` keys the select uses). */
export function runSortLabel(sort: RunSort): string {
  switch (sort) {
    case 'startedAt': return t('runs.started', 'Started');
    case 'finishedAt': return t('runs.finished', 'Finished');
    case 'duration': return t('runs.duration', 'Duration');
    case 'status': return t('runs.status', 'Status');
    default: return t('runs.created', 'Created');
  }
}
/**
 * portal#2291: what the polite live region says after a successful navigate,
 * read from the SERVED section (a clamped page reads true). Direction is not
 * part of it (Uma's row 3 on #2289); Q is at least 1, so an empty list reads
 * "page 1 of 1".
 */
export function runsAnnouncement(section: Pick<RunsSection, 'total' | 'sort' | 'page'>): string {
  const vars = { n: section.total, sort: runSortLabel(section.sort), page: section.page, pages: Math.max(1, Math.ceil(section.total / RUNS_PAGE_SIZE)) };
  return section.total === 1
    ? t('runs.announce.one', '{n} run, sorted by {sort}, page {page} of {pages}', vars)
    : t('runs.announce.many', '{n} runs, sorted by {sort}, page {page} of {pages}', vars);
}
