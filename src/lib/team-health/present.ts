/**
 * portal#2322 — display formatting of the server's teamHealth answer. The
 * server decides darkness (the gate's binding reading 1); these helpers only
 * shape the numbers it already answered: a duration ("how long it has
 * lasted") and the wake counts and ages (counts and ages only, never message
 * text — hrn:node:hadronmemory.com:specs:cor:agt:050:34).
 *
 * The TYPES and the validator live here — a client-safe module — because the
 * banner (client) and the server read share one contract home; a component
 * must not reach into `$lib/server/*`, even for a type (blind seat P3-12 on
 * #2718).
 */

/** The server's teamHealth answer for one App (hadron-server#4531). */
export type TeamHealth = {
  appId: string;
  dark: boolean;
  episodeStart: string | null;
  windowSeconds: number;
  workers: ReadonlyArray<{ workerId: string; role: string | null; oldestWakeAgeSeconds: number | null }>;
};

/** What the banner's endpoint answers: the read, a refusal, or a degrade. */
export type TeamHealthRead =
  | { kind: 'ok'; value: TeamHealth }
  | { kind: 'hidden' }
  | { kind: 'failed' };

/**
 * Refuse a malformed payload before it reaches a `$derived` on the shared App
 * layout (blind seat P3-7 on #2718): `wakeStats` throws on a missing
 * `workers`, and a throw inside a layout's derived breaks every App page. An
 * `ok` whose value fails this never becomes `read`; it degrades to `failed`
 * like any other unreadable answer.
 */
export function isTeamHealth(v: unknown): v is TeamHealth {
  if (typeof v !== 'object' || v === null) return false;
  const t = v as Record<string, unknown>;
  if (typeof t.appId !== 'string') return false;
  if (typeof t.dark !== 'boolean') return false;
  if (t.episodeStart !== null && typeof t.episodeStart !== 'string') return false;
  if (typeof t.windowSeconds !== 'number') return false;
  if (!Array.isArray(t.workers)) return false;
  return t.workers.every((w) => {
    if (typeof w !== 'object' || w === null) return false;
    const r = w as Record<string, unknown>;
    return (
      typeof r.workerId === 'string' &&
      (r.role === null || typeof r.role === 'string') &&
      (r.oldestWakeAgeSeconds === null || typeof r.oldestWakeAgeSeconds === 'number')
    );
  });
}

/** A span in seconds as "2h 13m" / "3d 2h" / "45s"; a negative span clamps to zero (clock skew). */
export function fmtDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(s / 86_400);
  const hours = Math.floor((s % 86_400) / 3_600);
  const minutes = Math.floor((s % 3_600) / 60);
  const seconds = s % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  if (minutes > 0) return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
  return `${seconds}s`;
}

/** How many workers have a due unacknowledged wake, and the oldest one's age. Pure display formatting. */
export function wakeStats(workers: ReadonlyArray<{ oldestWakeAgeSeconds: number | null }>): { count: number; oldestSeconds: number | null } {
  let count = 0;
  let oldest: number | null = null;
  for (const w of workers) {
    if (w.oldestWakeAgeSeconds == null) continue;
    count += 1;
    if (oldest == null || w.oldestWakeAgeSeconds > oldest) oldest = w.oldestWakeAgeSeconds;
  }
  return { count, oldestSeconds: oldest };
}
