/**
 * AppRun display helpers for the runs audit surface (#478 phase 3).
 * Pure functions — the pages stay thin and this stays testable.
 */
import { t } from '$lib/i18n/t';

/** The statuses this build knows (the server's AppRunStatus enum today). */
export type AppRunStatus = 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'TIMED_OUT' | 'CANCELLED';

/** The trigger kinds this build knows (the server's AppRunTriggerKind enum today). */
export type AppRunTriggerKind = 'SCHEDULE' | 'WEBHOOK' | 'MANUAL' | 'INTEGRATION' | 'SPAWN';

/**
 * A response value as this build may RECEIVE it (#1766): a known member, or a
 * well-shaped enum name a newer server added. `(string & {})` keeps the known
 * members' autocomplete without narrowing away the unknown ones. The URL
 * filter whitelist stays typed to the KNOWN unions — the portal never SENDS an
 * unknown enum to GraphQL.
 */
export type ReceivedRunStatus = AppRunStatus | (string & {});
export type ReceivedRunTriggerKind = AppRunTriggerKind | (string & {});

export interface AppRun {
  id: string;
  /**
   * The organization that owns the run's App, copied at mint. Null when a
   * person owns the App — never "no owner": exactly one of organizationId and
   * ownerUserId is set server-side (hrn:node:hadronmemory.com:specs:cor:agt:010:01). The portal does not
   * select ownerUserId today; a view that shows a run's owner needs it
   * (separate issue). Null is the stated exception that the runs of a
   * user-owned App exist at all (hrn:node:hadronmemory.com:specs:cor:dmo:050:12); it is dark in production until
   * PERSONAL_APP_RUNS_ENABLED turns on, and it is never coerced to a string.
   */
  organizationId: string | null;
  appId: string;
  agentId: string | null;
  userId: string | null;
  triggerKind: ReceivedRunTriggerKind;
  triggerId: string | null;
  entryNodeUrn: string;
  eventData: Record<string, unknown> | null;
  /** The run envelope (requires hadron-server#534; absent on older servers). */
  data?: Record<string, unknown> | null;
  policy: unknown;
  budgetTokens: number | null;
  budgetActions: number | null;
  status: ReceivedRunStatus;
  curNodeUrn: string | null;
  parentRunId: string | null;
  failure: Record<string, unknown> | null;
  timeoutMs: number | null;
  attempts: number;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  createdBy: string | null;
}

export const RUN_STATUSES: ReadonlyArray<AppRunStatus> = [
  'PENDING', 'RUNNING', 'COMPLETED', 'FAILED', 'TIMED_OUT', 'CANCELLED',
];

export const RUN_TRIGGER_KINDS: ReadonlyArray<AppRunTriggerKind> = [
  'SCHEDULE', 'WEBHOOK', 'MANUAL', 'INTEGRATION', 'SPAWN',
];

/**
 * #1766 — one display state per run status, in the style of `taskDisplayState`
 * (src/lib/agent-tasks/status.ts). Exhaustive: a status this build doesn't know
 * is `unknown` and renders its raw value beside the word "Unknown"; no fallback
 * branch claims a known state
 * (hrn:node:hadronmemory.com:hadron-portal:review:widening-a-union-recruits-every-fallback).
 */
export type RunStatusDisplay = AppRunStatus | 'unknown';

export function runStatusDisplay(status: ReceivedRunStatus): RunStatusDisplay {
  switch (status as string) {
    case 'PENDING':
      return 'PENDING';
    case 'RUNNING':
      return 'RUNNING';
    case 'COMPLETED':
      return 'COMPLETED';
    case 'FAILED':
      return 'FAILED';
    case 'TIMED_OUT':
      return 'TIMED_OUT';
    case 'CANCELLED':
      return 'CANCELLED';
    default:
      return 'unknown';
  }
}

/**
 * The chip's word: the status itself when known, `Unknown: {raw}` when not.
 * `known` lets a surface that localizes its known statuses (the runs table, #2286)
 * supply those words; the unknown branch is this function's alone, so every
 * surface shares one contract (#2315) and `known` never sees an unknown status.
 */
export function runStatusLabel(status: ReceivedRunStatus, known: (status: AppRunStatus) => string = (s) => s): string {
  const display = runStatusDisplay(status);
  return display === 'unknown' ? t('runs.unknown', 'Unknown: {raw}', { raw: status }) : known(display);
}

/**
 * A run the kill switch can still stop — never one whose status is unknown
 * (#1766). The detail page also polls only while this is true: an unknown
 * status may or may not be live, and the portal claims nothing about it — the
 * reader reloads. When a server adds a genuinely live status, teaching the
 * portal that member (and its polling) is that upgrade's portal work.
 */
export function isCancellable(status: ReceivedRunStatus): boolean {
  return status === 'PENDING' || status === 'RUNNING';
}

/**
 * API dates are ISO 8601 as of hadron-server#205 (PR #834), which retyped
 * every date-valued OUTPUT field to a `DateTime` scalar; the spec-040
 * surfaces previously emitted epoch-millis strings. The numeric branch is
 * kept as tolerance for a portal running ahead of its server during a
 * deploy — it can go once no pre-#834 server is reachable.
 */
export function parseApiDate(s: string | null | undefined): Date | null {
  if (!s) return null;
  const d = /^\d+$/.test(s) ? new Date(Number(s)) : new Date(s);
  return isNaN(d.getTime()) ? null : d;
}

/** Pinned locale (SSR/client hydration parity) with time — runs are recent. */
export function fmtRunTime(s: string | null | undefined): string {
  const d = parseApiDate(s);
  return d
    ? d.toLocaleString('en-US', {
        year: 'numeric', month: 'short', day: 'numeric',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
      })
    : '—';
}

/** "3s" / "2m 10s" between start and finish; em-dash when either is missing. */
export function runDuration(run: Pick<AppRun, 'startedAt' | 'finishedAt'>): string {
  const start = parseApiDate(run.startedAt);
  const end = parseApiDate(run.finishedAt);
  if (!start || !end) return '—';
  const ms = end.getTime() - start.getTime();
  if (ms < 0) return '—';
  if (ms < 1000) return `${ms}ms`;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m ${s % 60}s`;
}

/**
 * Status chip Tailwind classes — green/red/amber/zinc family per outcome. An
 * unknown status gets the neutral outline (the agent-tasks unknown chip,
 * src/lib/agent-tasks/status.ts:75-76): it claims no state, so it borrows no
 * state's colour either (#1766).
 */
export function statusChipClass(status: ReceivedRunStatus): string {
  switch (runStatusDisplay(status)) {
    case 'COMPLETED':
      return 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300';
    case 'FAILED':
    case 'TIMED_OUT':
      return 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300';
    case 'RUNNING':
      return 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300';
    case 'CANCELLED':
      return 'bg-zinc-200 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400';
    case 'PENDING':
      return 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300';
    case 'unknown':
      return 'border border-zinc-300 text-zinc-600 dark:border-zinc-600 dark:text-zinc-300';
  }
}

/**
 * "Schedule · morning-digest" / "Manual" — trigger kind + name when known. A
 * trigger kind this build doesn't know renders `Unknown: {raw}`, never a
 * capitalised guess (#1766).
 */
export function describeTrigger(run: Pick<AppRun, 'triggerKind' | 'eventData'>): string {
  const known = (RUN_TRIGGER_KINDS as readonly string[]).includes(run.triggerKind);
  const kind = known
    ? run.triggerKind.charAt(0) + run.triggerKind.slice(1).toLowerCase()
    : t('runs.unknown', 'Unknown: {raw}', { raw: run.triggerKind });
  const name =
    run.eventData && typeof run.eventData === 'object'
      ? (run.eventData as Record<string, unknown>).scheduleName ??
        (run.eventData as Record<string, unknown>).webhookName
      : null;
  return typeof name === 'string' && name !== '' ? `${kind} · ${name}` : kind;
}

/**
 * Entry-node display label: the node's loc, with the memory prefix dropped
 * (the full URN belongs in a title/<Urn> chip). Returns the input unchanged
 * when there's no memory separator to strip.
 */
export function entryNodeLabel(urn: string): string {
  const sep = urn.lastIndexOf('::');
  return sep >= 0 ? urn.slice(sep + 2) : urn;
}

/** The failure code (EDGE_CONDITION_ERROR, MAX_HOPS_EXCEEDED, …), if any. */
export function failureCode(run: Pick<AppRun, 'failure'>): string | null {
  const code = run.failure && typeof run.failure === 'object' ? (run.failure as Record<string, unknown>).code : null;
  return typeof code === 'string' ? code : null;
}

/** The stored reason (`failure.reason`), if any. */
export function failureReason(run: Pick<AppRun, 'failure'>): string | null {
  const reason = run.failure && typeof run.failure === 'object' ? (run.failure as Record<string, unknown>).reason : null;
  return typeof reason === 'string' ? reason : null;
}

/**
 * The portal's own sentence for a stored failure reason it knows (C3-R8 (a)); null otherwise, so the page keeps
 * showing the server's code and message. A run stopped before any work, with no amount named.
 */
export function failureSentence(run: Pick<AppRun, 'failure'>): string | null {
  return failureReason(run) === 'DENIED_CREDITS'
    ? t('run.failure.denied-credits', 'This run stopped because the account has no AI credit left.')
    : null;
}

export function failureMessage(run: Pick<AppRun, 'failure'>): string | null {
  const msg = run.failure && typeof run.failure === 'object' ? (run.failure as Record<string, unknown>).message : null;
  return typeof msg === 'string' ? msg : null;
}

/**
 * Best-effort URN of the default run record: `runs:<runId>` in the ENTRY
 * node's memory. Only correct when the flow's last node had no output
 * spec and the flow stayed in the entry memory — the common case for
 * manual test runs; callers should label it "may not exist".
 */
export function defaultRunRecordUrn(run: Pick<AppRun, 'id' | 'entryNodeUrn'>): string | null {
  const sep = run.entryNodeUrn.lastIndexOf('::');
  if (sep <= 0) return null;
  return `${run.entryNodeUrn.slice(0, sep)}::runs:${run.id}`;
}

/**
 * Envelope keys the UI shows — `__`-prefixed keys are runner plumbing
 * (invisible to conditions/templates) and never author-relevant.
 */
export function visibleEnvelope(data: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  if (!data || typeof data !== 'object') return null;
  const entries = Object.entries(data).filter(([k]) => !k.startsWith('__'));
  return entries.length > 0 ? Object.fromEntries(entries) : null;
}

/**
 * One COMPLETED hop of AppRun.hops (#482 / hadron-server#538). `edgeOut` is the
 * routing edge taken FROM this hop (null on the last); a hop that failed
 * mid-execution has no element, so the failed/current step is never in the
 * trail — it is `curNodeUrn` plus `failure`.
 */
export interface RunHop {
  node: string;
  /** The routing edge NAME taken from this hop (the producer's edgeName) — not a URN. */
  edgeOut: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  /** null = unknown (the server recorded nothing); 0 is a real zero. */
  tokensSpent: number | null;
}

export type RunTrail = { state: 'ready'; hops: RunHop[] } | { state: 'unavailable' };

const UNAVAILABLE: RunTrail = { state: 'unavailable' };

/**
 * Validate the untyped `hops` JSON. Absent, non-array, or ANY malformed element
 * makes the whole trail unavailable: a partial trail would silently drop steps,
 * and an invented zero-hop trail reads as "the run did nothing".
 */
export function parseHops(raw: unknown): RunTrail {
  if (!Array.isArray(raw)) return UNAVAILABLE;
  const hops: RunHop[] = [];
  for (const el of raw) {
    if (!el || typeof el !== 'object' || Array.isArray(el)) return UNAVAILABLE;
    const o = el as Record<string, unknown>;
    if (typeof o.node !== 'string' || o.node === '') return UNAVAILABLE;
    const edgeOut = o.edgeOut ?? null;
    if (edgeOut !== null && typeof edgeOut !== 'string') return UNAVAILABLE;
    const times: Array<string | null> = [];
    for (const key of ['startedAt', 'finishedAt'] as const) {
      const v = o[key] ?? null;
      if (v === null) {
        times.push(null);
        continue;
      }
      // The producer (hadron-server jobs/appRuns.ts) writes Date.now() — JSON
      // NUMBERS, not Date-scalar strings, since `hops` is untyped JSON. ISO strings
      // are accepted too. Normalised to ISO so every consumer sees one shape.
      const d = typeof v === 'number' ? (Number.isFinite(v) && v >= 0 ? new Date(v) : null)
        : typeof v === 'string' ? parseApiDate(v) : null;
      if (!d || isNaN(d.getTime())) return UNAVAILABLE;
      times.push(d.toISOString());
    }
    const tokens = o.tokensSpent ?? null;
    if (tokens !== null && (typeof tokens !== 'number' || !Number.isInteger(tokens) || tokens < 0)) {
      return UNAVAILABLE;
    }
    hops.push({ node: o.node, edgeOut: edgeOut as string | null, startedAt: times[0], finishedAt: times[1], tokensSpent: tokens });
  }
  return { state: 'ready', hops };
}

/** Token count with thousands separators (pinned locale); em-dash when unknown. */
export function fmtHopTokens(n: number | null): string {
  return n === null ? '—' : n.toLocaleString('en-US');
}

/** Duration of one hop; em-dash when either time is missing or the order is impossible. */
export function fmtHopDuration(startedAt: string | null, finishedAt: string | null): string {
  return runDuration({ startedAt, finishedAt });
}
