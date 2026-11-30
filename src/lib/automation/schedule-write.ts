import { cronFor, timingFromSchedule, type StoredTiming, type Timing } from './schedule-timing';

/**
 * portal#1701 — what the portal SENDS to createAgentSchedule / updateAgentSchedule.
 *
 * The server's approval pin covers the entry graph, not timing or name. But supplying `entryNodeUrn`, `runAsSelf`,
 * `aiConfigName` or `agentRef` re-captures the pin even when the value is unchanged, and supplying `cron` or
 * `timezone` rewrites timing. So an edit sends ONLY the fields the user changed, and never `timezone`: the schedule
 * keeps the zone it was made in. Whether the edit left the schedule needing approval is read from the server's
 * `automationApproval.state` afterwards, never predicted here.
 */

export interface StoredSchedule extends StoredTiming {
  id: string;
  name: string;
  entryNodeUrn: string;
  enabled: boolean;
  /** portal#1926: the Agent the schedule runs, or null for a legacy schedule that never named one. */
  agentId: string | null;
}

export interface CreateScheduleInput {
  appRef: string;
  name: string;
  entryNodeUrn: string;
  cron?: string;
  runAt?: string;
  timezone: string;
  /** portal#1926: set only when the user chose an Agent (an App with several); absent, the server's default or refusal decides. */
  agentRef?: string;
}

export function createScheduleInput(args: { appRef: string; name: string; entryNodeUrn: string; zone: string; timing: Timing; agentRef?: string }): CreateScheduleInput {
  const { appRef, name, entryNodeUrn, zone, timing } = args;
  // The server would default a missing zone to UTC and the schedule would fire at the wrong hour: refuse here.
  if (!zone.trim()) throw new RangeError('a new schedule needs a timezone');
  const agentRef = args.agentRef?.trim();
  const base = { appRef, name, entryNodeUrn, timezone: zone.trim(), ...(agentRef ? { agentRef } : {}) };
  if (timing.kind === 'once') return { ...base, runAt: timing.at };
  return { ...base, cron: cronFor(timing) };
}

/**
 * What the portal sends to previewAgentSchedule (hadron-server#3457): the same timing and entry a create would send,
 * and nothing else. No name, policy or scope: none of them enters the pin or the summary, so the preview does not
 * validate them and create may still refuse them.
 */
export type PreviewScheduleInput = Omit<CreateScheduleInput, 'name'>;
export function previewScheduleInput(args: { appRef: string; entryNodeUrn: string; zone: string; timing: Timing; agentRef?: string }): PreviewScheduleInput {
  const { name: _name, ...rest } = createScheduleInput({ ...args, name: '' });
  return rest;
}

export interface ScheduleUpdateInput {
  enabled?: boolean;
  name?: string;
  entryNodeUrn?: string;
  cron?: string;
  runAt?: string;
  /** portal#1926: only when the user chose an Agent other than the stored one. */
  agentRef?: string;
}

const same = (a: Timing | null, b: Timing | null) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The fields that differ from what is stored. `timing` null means the user left it alone (the form of a custom cron
 * offers no plain control until the user asks to change it). Re-picking what the stored cron already means is not
 * a change either, so `0 9 * * 1-5` re-saved as "weekdays at 09:00" is not rewritten to `0 9 * * 1,2,3,4,5`.
 */
export function updateScheduleInput(current: StoredSchedule, form: { name: string; entryNodeUrn: string; timing: Timing | null; agentRef?: string }): ScheduleUpdateInput {
  const out: ScheduleUpdateInput = {};
  if (form.name !== current.name) out.name = form.name;
  if (form.entryNodeUrn !== current.entryNodeUrn) out.entryNodeUrn = form.entryNodeUrn;
  // Re-picking the stored Agent, or choosing none, is not a change: agentRef re-captures the approval pin.
  const agentRef = form.agentRef?.trim();
  if (agentRef && agentRef !== current.agentId) out.agentRef = agentRef;
  if (form.timing && !same(form.timing, timingFromSchedule(current))) {
    if (form.timing.kind === 'once') out.runAt = form.timing.at;
    else out.cron = cronFor(form.timing);
  }
  return out;
}
