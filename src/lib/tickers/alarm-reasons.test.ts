/**
 * portal#2941 — the alarm-reasons field of the ticker and template forms, read from the POST.
 *
 * `alarmReasons` is a free list of `alarm:<event-type>` strings beside the closed `reasons` enum
 * (hadron-server#5794). The portal keeps no allow-list of event types and does not re-implement
 * the server's `team.dark` exclusion: the server's refusal is the answer. What the portal does
 * own is "send it only when the reader changed it", so an unrelated save never rewrites it.
 */
import { describe, expect, it } from 'vitest';
import { readAlarmReasons } from './alarm-reasons';

function fd(fields: Record<string, string | string[]>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const x of Array.isArray(v) ? v : [v]) f.append(k, x);
  return f;
}

describe('readAlarmReasons', () => {
  it('a form that did not show the field says nothing about it', () => {
    expect(readAlarmReasons(fd({ alarmReasons: ['alarm:stall.no-progress'] }))).toBeNull();
  });

  it('an unchanged list is read as current and not changed', () => {
    const r = readAlarmReasons(fd({ alarmReasonsShown: '1', alarmReasonsWas: JSON.stringify(['alarm:a.b', 'alarm:c.d']), alarmReasons: ['alarm:c.d', 'alarm:a.b'] }));
    expect(r).toEqual({ current: ['alarm:c.d', 'alarm:a.b'], changed: false });
  });

  it('an added entry is a change, sent as the whole list', () => {
    const r = readAlarmReasons(fd({ alarmReasonsShown: '1', alarmReasonsWas: '[]', alarmReasons: ['alarm:stall.not-started'] }));
    expect(r).toEqual({ current: ['alarm:stall.not-started'], changed: true });
  });

  it('removing the last entry is a change to the empty list', () => {
    const r = readAlarmReasons(fd({ alarmReasonsShown: '1', alarmReasonsWas: JSON.stringify(['alarm:a.b']) }));
    expect(r).toEqual({ current: [], changed: true });
  });

  it('trims, drops blanks and repeats, and forwards anything else untouched (the server judges the grammar)', () => {
    const r = readAlarmReasons(fd({ alarmReasonsShown: '1', alarmReasonsWas: '[]', alarmReasons: [' alarm:x.y ', '', 'alarm:x.y', 'alarm:team.dark', 'not-even-alarm'] }));
    expect(r).toEqual({ current: ['alarm:x.y', 'alarm:team.dark', 'not-even-alarm'], changed: true });
  });

  it('a stored list the form cannot parse is treated as changed only if the reader sent entries', () => {
    expect(readAlarmReasons(fd({ alarmReasonsShown: '1', alarmReasonsWas: 'not json' }))).toEqual({ current: [], changed: false });
    expect(readAlarmReasons(fd({ alarmReasonsShown: '1', alarmReasonsWas: 'not json', alarmReasons: ['alarm:a.b'] }))).toEqual({ current: ['alarm:a.b'], changed: true });
  });
});
