import { ClientError } from 'graphql-request';
import { describe, expect, it, vi } from 'vitest';
import { APP_INSTALLED_AGENTS_QUERY } from './queries';
import { AGENT_SCHEDULES_QUERY, createSchedule, loadScheduleAgentChoice, previewSchedule, readScheduleAgentRoster, setScheduleEnabled, updateSchedule } from './automation-schedule';

/** portal#1926 — the typed refusals of hadron-server#3911, and which installed Agents the picker offers. */
const refusal = (code: string) => new ClientError({ status: 200, errors: [{ message: 'raw server words', extensions: { code } }] } as never, { query: 'mutation X { y }', variables: {} });
const clientOf = (request: (q: string, v: Record<string, unknown>) => Promise<unknown>) => ({ request }) as never;
const A = { id: 'a1', name: 'Alpha', urn: 'hrn:agent:acme.com:alpha' };
const B = { id: 'a2', name: 'Beta', urn: 'hrn:agent:acme.com:beta' };

describe('the schedule read carries the stored Agent', () => {
  it('selects agentId', () => { expect(AGENT_SCHEDULES_QUERY).toMatch(/\bagentId\b/); });
});

describe('typed refusals', () => {
  it.each([
    ['RUN_AGENT_REQUIRED', 'agent-required'],
    ['BOOT_PROMPT_NOT_SET', 'no-agent-installed'],
  ] as const)('%s maps to %s on create, update, resume and preview', async (code, reason) => {
    const failing = clientOf(async () => { throw refusal(code); });
    for (const result of [
      await createSchedule(failing, { appRef: 'a', name: 'n', entryNodeUrn: 'u', cron: '0 9 * * *', timezone: 'UTC' }),
      await updateSchedule(failing, 's1', { name: 'x' }),
      await setScheduleEnabled(failing, 's1', true),
      await previewSchedule(failing, { appRef: 'a', entryNodeUrn: 'u', cron: '0 9 * * *', timezone: 'UTC' }),
    ]) expect(result).toEqual({ ok: false, reason });
  });
  it('every prior code still maps, and an unknown one is rethrown', async () => {
    expect(await updateSchedule(clientOf(async () => { throw refusal('FORBIDDEN'); }), 's1', {})).toEqual({ ok: false, reason: 'forbidden' });
    expect(await updateSchedule(clientOf(async () => { throw refusal('NOT_FOUND'); }), 's1', {})).toEqual({ ok: false, reason: 'not-found' });
    expect(await updateSchedule(clientOf(async () => { throw refusal('BAD_USER_INPUT'); }), 's1', {})).toEqual({ ok: false, reason: 'invalid' });
    await expect(updateSchedule(clientOf(async () => { throw refusal('INTERNAL_SERVER_ERROR'); }), 's1', {})).rejects.toBeInstanceOf(ClientError);
  });
});

describe('loadScheduleAgentChoice: the picker is for an App with SEVERAL installs', () => {
  const read = (appAgents: unknown) => loadScheduleAgentChoice(clientOf(async (q) => { expect(q).toBe(APP_INSTALLED_AGENTS_QUERY); return { app: { id: 'app-1', appAgents } }; }), 'app-1');
  it('several installed Agents: the readable ones', async () => { expect(await read([{ agent: A }, { agent: B }])).toEqual([A, B]); });
  it('one installed Agent: no picker', async () => { expect(await read([{ agent: A }])).toBeNull(); });
  it('none installed, or a withheld roster: no picker', async () => { expect(await read([])).toBeNull(); expect(await read(null)).toBeNull(); });
  it('counts installs, not readable Agents: an unreadable second install still means several', async () => { expect(await read([{ agent: A }, { agent: null }])).toEqual([A]); });
  it('a failed read is no picker, never a thrown page error: the server\'s refusal says the rest', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await loadScheduleAgentChoice(clientOf(async () => { throw new Error('boom'); }), 'app-1')).toBeNull();
    warn.mockRestore();
  });
});

describe('readScheduleAgentRoster tells an unavailable roster from a confirmed one', () => {
  it('a confirmed zero-, one- or several-Agent roster is ok, with the picker choice', async () => {
    const read = (appAgents: unknown) => readScheduleAgentRoster(clientOf(async () => ({ app: { id: 'app-1', appAgents } })), 'app-1');
    expect(await read([])).toEqual({ ok: true, choice: null });
    expect(await read([{ agent: A }])).toEqual({ ok: true, choice: null });
    expect(await read([{ agent: A }, { agent: B }])).toEqual({ ok: true, choice: [A, B] });
  });
  it('a missing App or a withheld roster is unavailable too, never a confirmed empty one', async () => {
    const read = (r: unknown) => readScheduleAgentRoster(clientOf(async () => r), 'app-1');
    expect(await read({ app: null })).toEqual({ ok: false });
    expect(await read({ app: { id: 'app-1', appAgents: null } })).toEqual({ ok: false });
    // the picker's page load still reads either as no picker
    expect(await loadScheduleAgentChoice(clientOf(async () => ({ app: null })), 'app-1')).toBeNull();
  });
  it('a failed read is unavailable, never a roster', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await readScheduleAgentRoster(clientOf(async () => { throw new Error('boom'); }), 'app-1')).toEqual({ ok: false });
    warn.mockRestore();
  });
});
