import type { GraphQLClient } from 'graphql-request';
import { extractGqlErrorCode } from '$lib/server/gqlError';
import type { StoredSchedule } from '$lib/automation/schedule-write';
import type { CreateScheduleInput, PreviewScheduleInput, ScheduleUpdateInput } from '$lib/automation/schedule-write';
import type { ScheduleRefusal } from '$lib/automation/schedule-refusal';
import { runAgentChoice } from '$lib/run-agent';
import type { InstalledAgent } from '$lib/app-installed-agents';
import { APP_INSTALLED_AGENTS_QUERY } from '$lib/server/queries';

/**
 * portal#1701 — the reads and writes behind creating, editing, pausing and resuming a schedule.
 *
 * The portal adds no access gate of its own: who may do what is the server's answer (create needs an org admin;
 * edit and resume need an org admin AND the schedule's creator; any admin may pause). A refusal is mapped to a
 * code and nothing else, because the server's words name the mechanism ("stored run-as user"); the page says who
 * to ask in its own plain words. Only the codes the server is known to send for these calls are mapped; anything
 * else is rethrown (hrn:node:hadronmemory.com:hadron-portal:review:clienterror-map-known-codes-only).
 */

export interface ListedSchedule extends StoredSchedule {
  nextRunAt: string | null;
  lastRunAt: string | null;
  userId: string | null;
  createdBy: string | null;
}

export const AGENT_SCHEDULES_QUERY = /* GraphQL */ `
  query AgentSchedules($appRef: String!, $limit: Int, $offset: Int) {
    agentSchedules(appRef: $appRef, limit: $limit, offset: $offset) {
      total
      items { id name entryNodeUrn cron runAt timezone enabled agentId nextRunAt lastRunAt userId createdBy }
    }
  }
`;

export const CREATE_AGENT_SCHEDULE_MUTATION = /* GraphQL */ `
  mutation CreateAgentSchedule($input: CreateAgentScheduleInput!) {
    createAgentSchedule(input: $input) { id }
  }
`;

export const UPDATE_AGENT_SCHEDULE_MUTATION = /* GraphQL */ `
  mutation UpdateAgentSchedule($id: ID!, $input: UpdateAgentScheduleInput!) {
    updateAgentSchedule(id: $id, input: $input) { id }
  }
`;

export const PREVIEW_AGENT_SCHEDULE_QUERY = /* GraphQL */ `
  query PreviewAgentSchedule($input: PreviewAgentScheduleInput!) {
    previewAgentSchedule(input: $input) {
      outcome
      reason
      hash
      summary { name schedule reads writes tools limits cannotDo }
    }
  }
`;

const PAGE = 200; // the server's own cap per page

/**
 * Every schedule of the App. `visible: false` is a reader the server refuses (reading schedules needs an org admin):
 * the list then shows no timing at all, rather than an empty-looking answer.
 */
export async function loadSchedules(client: GraphQLClient, appRef: string): Promise<{ visible: boolean; schedules: ListedSchedule[] }> {
  const schedules: ListedSchedule[] = [];
  try {
    for (let offset = 0; ; ) {
      const r = await client.request<{ agentSchedules: { total: number; items: ListedSchedule[] } }>(AGENT_SCHEDULES_QUERY, { appRef, limit: PAGE, offset });
      schedules.push(...r.agentSchedules.items);
      offset += r.agentSchedules.items.length;
      // An empty page ends it even if the total claims more, so a drifting total cannot loop.
      if (r.agentSchedules.items.length === 0 || offset >= r.agentSchedules.total) break;
    }
  } catch (e) {
    if (extractGqlErrorCode(e) === 'FORBIDDEN') return { visible: false, schedules: [] };
    throw e;
  }
  return { visible: true, schedules };
}

export type ScheduleWrite = { ok: true; id: string } | { ok: false; reason: ScheduleRefusal };

const REASONS: Record<string, ScheduleRefusal> = {
  FORBIDDEN: 'forbidden',
  RELATIONSHIP_MISSING: 'forbidden',
  NOT_FOUND: 'not-found',
  BAD_USER_INPUT: 'invalid',
  // hadron-server#3911 (hrn:node:hadronmemory.com:specs:cor:agt:040:10): a schedule names its Agent like a manual run does.
  RUN_AGENT_REQUIRED: 'agent-required',
  BOOT_PROMPT_NOT_SET: 'no-agent-installed',
};

/**
 * portal#1926 — the Agents to offer on a schedule, or `null` for "no picker": the picker exists only for an App with
 * several installed Agents (the manual-run rule of portal#1449). With none or one the portal sends no agentRef and the
 * server's own default or refusal decides. A failed or withheld read is no picker too, never a failed page: the
 * server's refusal says the rest, in plain words.
 */
export type ScheduleAgentRoster = { ok: true; choice: InstalledAgent[] | null } | { ok: false };

/**
 * The roster read, with a failed read told apart from a confirmed one: an action that is handed an Agent to send must
 * not read "the roster is down" as "there is no picker" and quietly drop it (portal#1926 blind review).
 */
export async function readScheduleAgentRoster(client: GraphQLClient, appRef: string): Promise<ScheduleAgentRoster> {
  try {
    const r = await client.request<{ app: { appAgents: { agent: InstalledAgent | null }[] | null } | null }>(APP_INSTALLED_AGENTS_QUERY, { ref: appRef });
    // A missing App or a withheld roster (`appAgents` null) is not a confirmed roster: a posted Agent is refused, not dropped.
    if (!r.app || r.app.appAgents == null) return { ok: false };
    return { ok: true, choice: runAgentChoice(r.app.appAgents) };
  } catch (e) {
    console.warn('[automation-schedule] installed Agents read failed', e);
    return { ok: false };
  }
}

/** The picker's Agents for a page load: a failed read is no picker, never a failed page. */
export async function loadScheduleAgentChoice(client: GraphQLClient, appRef: string): Promise<InstalledAgent[] | null> {
  const roster = await readScheduleAgentRoster(client, appRef);
  return roster.ok ? roster.choice : null;
}

/** One mutation call, never a retry. */
async function write(run: () => Promise<string>): Promise<ScheduleWrite> {
  try {
    return { ok: true, id: await run() };
  } catch (e) {
    const code = extractGqlErrorCode(e);
    if (code !== null && Object.hasOwn(REASONS, code)) return { ok: false, reason: REASONS[code] };
    throw e;
  }
}

export const createSchedule = (client: GraphQLClient, input: CreateScheduleInput) =>
  write(async () => (await client.request<{ createAgentSchedule: { id: string } }>(CREATE_AGENT_SCHEDULE_MUTATION, { input })).createAgentSchedule.id);

export const updateSchedule = (client: GraphQLClient, id: string, input: ScheduleUpdateInput) =>
  write(async () => (await client.request<{ updateAgentSchedule: { id: string } }>(UPDATE_AGENT_SCHEDULE_MUTATION, { id, input })).updateAgentSchedule.id);

/**
 * Pause is exactly `{enabled:false}`: the server lets any org admin stop a schedule only when that is the whole
 * edit. Resume is `{enabled:true}`, which is NOT stop-only, so it needs the creator.
 */
export const setScheduleEnabled = (client: GraphQLClient, id: string, enabled: boolean) => updateSchedule(client, id, { enabled });

export interface SchedulePreviewSummary { reads: string[]; writes: string[]; tools: string[]; limits: string[]; cannotDo: string[] }
/** `summary.schedule` is deliberately not carried: it quotes the raw cron, and the page says when in its own words. */
export type SchedulePreview =
  | { ok: true; outcome: 'ADOPTABLE'; summary: SchedulePreviewSummary }
  | { ok: true; outcome: 'CANNOT_BE_ADOPTED'; reason: 'MEMORY_UNREADABLE' | 'OTHER' }
  | { ok: false; reason: ScheduleRefusal };

/**
 * What a schedule would do before it exists (hadron-server#3457). Nothing is written. Refusals are create's own
 * (admin, App, Agent, timing); an entry that cannot be adopted is a typed result, not an error. A result the portal
 * does not know how to read is not shown as adoptable: it is rethrown.
 */
export async function previewSchedule(client: GraphQLClient, input: PreviewScheduleInput): Promise<SchedulePreview> {
  type Raw = { outcome: string; reason: string | null; summary: (SchedulePreviewSummary & { name: string; schedule: string | null }) | null };
  let raw: Raw;
  try {
    raw = (await client.request<{ previewAgentSchedule: Raw }>(PREVIEW_AGENT_SCHEDULE_QUERY, { input })).previewAgentSchedule;
  } catch (e) {
    const code = extractGqlErrorCode(e);
    if (code !== null && Object.hasOwn(REASONS, code)) return { ok: false, reason: REASONS[code] };
    throw e;
  }
  if (raw.outcome === 'ADOPTABLE' && raw.summary) {
    const { reads, writes, tools, limits, cannotDo } = raw.summary;
    return { ok: true, outcome: 'ADOPTABLE', summary: { reads, writes, tools, limits, cannotDo } };
  }
  if (raw.outcome === 'CANNOT_BE_ADOPTED') return { ok: true, outcome: 'CANNOT_BE_ADOPTED', reason: raw.reason === 'MEMORY_UNREADABLE' ? 'MEMORY_UNREADABLE' : 'OTHER' };
  throw new Error(`previewAgentSchedule: unreadable outcome ${raw.outcome}`);
}
