/**
 * portal#2941 — the `alarmReasons` field of the ticker and template forms, read from the POST.
 *
 * `alarmReasons` is a list of `alarm:<event-type>` strings that sits beside the closed `reasons`
 * enum (hadron-server#5794; the string and the `team.dark` exclusion are the server's, Proposed under
 * hrn:node:hadronmemory.com:specs:cor:agt:080:01). The portal keeps no allow-list of event types and
 * does not re-implement the exclusion: the server's refusal is shown as it comes. What the portal
 * owns is sending the list only when the reader changed it, so an unrelated save never rewrites it.
 *
 * The form posts three things: `alarmReasonsShown` (the control was on screen), `alarmReasonsWas`
 * (the stored list as JSON) and one `alarmReasons` value per entry now in the list.
 */

/** Trimmed, blank-free, de-duplicated, order kept. Nothing else is judged here. */
function cleaned(values: FormDataEntryValue[]): string[] {
  const seen = new Set<string>();
  for (const v of values) {
    if (typeof v !== 'string') continue;
    const s = v.trim();
    if (s) seen.add(s);
  }
  return [...seen];
}

function storedList(raw: FormDataEntryValue | null): string[] | null {
  if (typeof raw !== 'string') return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.every((x) => typeof x === 'string') ? (parsed as string[]) : null;
  } catch {
    return null;
  }
}

/**
 * The list the form now holds and whether it differs from the stored one, or null when the form did
 * not show the control (a server that sent no `alarmReasons` gets no control and sends nothing).
 */
export function readAlarmReasons(fd: FormData): { current: string[]; changed: boolean } | null {
  if (fd.get('alarmReasonsShown') !== '1') return null;
  const current = cleaned(fd.getAll('alarmReasons'));
  const was = storedList(fd.get('alarmReasonsWas')) ?? [];
  const changed = current.length !== was.length || current.some((r) => !was.includes(r));
  return { current, changed };
}
