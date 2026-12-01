/**
 * portal#1926 (V70/V71) — editing which Agent a schedule runs. agentRef goes out only when the user chose one that
 * differs from the stored one, so an unrelated edit never re-captures the approval pin; a legacy schedule with no Agent
 * in a multi-Agent App is given one by an edit, after which re-enabling works.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AGENT_TASKS_APP_QUERY, APP_INSTALLED_AGENTS_QUERY } from '$lib/server/queries';
import { AGENT_SCHEDULES_QUERY, UPDATE_AGENT_SCHEDULE_MUTATION } from '$lib/server/automation-schedule';
import { AUTOMATION_APPROVAL_QUERY } from '$lib/server/automation-approval';

const request = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));
vi.mock('$lib/server/node-memories', () => ({ loadNodeMemories: () => Promise.resolve({ kind: 'ok', value: [] }) }));

const app = { id: 'app-1', name: 'Team', urn: 'hrn:app:acme.com:team', organizationId: null };
const agent = (n: number) => ({ agent: { id: `a${n}`, name: `Agent ${n}`, urn: `hrn:agent:acme.com:agent-${n}` } });
const stored = (over: Record<string, unknown> = {}) => ({ id: 'sch-1', name: 'Digest', entryNodeUrn: 'hrn:node:acme.com:m:e', cron: '0 9 * * *', runAt: null, timezone: 'Europe/Berlin', enabled: false, agentId: null, nextRunAt: null, lastRunAt: null, userId: 'u1', createdBy: 'u1', ...over });
const gqlError = (code: string) => ({ response: { errors: [{ message: 'raw words', extensions: { code } }] } });
const locals = { token: 'tok', user: { id: 'u1' }, impersonation: null };
const same = { entryNodeUrn: 'hrn:node:acme.com:m:e', name: 'Digest', when: 'daily', time: '09:00' };

function serve(schedule: unknown, installed: unknown, update: () => unknown = () => ({ updateAgentSchedule: { id: 'sch-1' } })) {
  request.mockReset();
  request.mockImplementation(async (q: string) => {
    if (q === AGENT_TASKS_APP_QUERY) return { app };
    if (q === AGENT_SCHEDULES_QUERY) return { agentSchedules: { total: 1, items: [schedule] } };
    if (q === APP_INSTALLED_AGENTS_QUERY) return { app: { id: 'app-1', appAgents: installed } };
    if (q === UPDATE_AGENT_SCHEDULE_MUTATION) return update();
    if (q === AUTOMATION_APPROVAL_QUERY) return { automationApproval: { state: 'ADOPTED', hash: 'h', depth: {}, summary: { name: 'Digest', schedule: null, reads: [], writes: [], tools: [], limits: [], cannotDo: [], flows: [] } } };
    throw new Error(`unrouted: ${q}`);
  });
}
const updates = () => request.mock.calls.filter((c) => c[0] === UPDATE_AGENT_SCHEDULE_MUTATION).map((c) => c[1]);
async function save(fields: Record<string, string>) {
  const { actions } = await import('./+page.server');
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.append(k, v);
  return (await (actions as unknown as { default: (e: never) => Promise<unknown> }).default({ request: new Request('http://localhost/x', { method: 'POST', body }), params: { appId: 'app-1', kind: 'schedule', ref: 'sch-1' }, locals } as never)) as { status?: number; data?: Record<string, any> } & Record<string, any>;
}
beforeEach(() => { request.mockReset(); });

describe('edit with several installed Agents', () => {
  it('naming an Agent on a legacy schedule that has none sends agentRef alone', async () => {
    serve(stored(), [agent(1), agent(2)]);
    expect(await save({ ...same, agentRef: 'a2' })).toMatchObject({ saved: true });
    expect(updates()).toEqual([{ id: 'sch-1', input: { agentRef: 'a2' } }]);
  });
  it('an unchanged schedule sends no agentRef, even though the form carries the stored Agent', async () => {
    serve(stored({ agentId: 'a1' }), [agent(1), agent(2)]);
    expect(await save({ ...same, agentRef: 'a1' })).toEqual({ nothingToChange: true });
    expect(updates()).toEqual([]);
  });
  it('a rename alone sends the name alone: the pin is not re-captured', async () => {
    serve(stored({ agentId: 'a1' }), [agent(1), agent(2)]);
    await save({ ...same, name: 'Renamed', agentRef: 'a1' });
    expect(updates()).toEqual([{ id: 'sch-1', input: { name: 'Renamed' } }]);
  });
  it('leaving a legacy schedule with no Agent unchosen is not an error: a rename goes through', async () => {
    serve(stored(), [agent(1), agent(2)]);
    await save({ ...same, name: 'Renamed', agentRef: '' });
    expect(updates()).toEqual([{ id: 'sch-1', input: { name: 'Renamed' } }]);
  });
  it('changing the Agent sends it alone', async () => {
    serve(stored({ agentId: 'a1' }), [agent(1), agent(2)]);
    await save({ ...same, agentRef: 'a2' });
    expect(updates()).toEqual([{ id: 'sch-1', input: { agentRef: 'a2' } }]);
  });
  it('refuses an Agent that is not installed, and writes nothing', async () => {
    serve(stored(), [agent(1), agent(2)]);
    expect(await save({ ...same, agentRef: 'elsewhere' })).toMatchObject({ status: 400, data: { failure: { field: 'agent' } } });
    expect(updates()).toEqual([]);
  });
});

describe('edit with none or one installed Agent: no picker, no agentRef', () => {
  it.each([['none', []], ['one', [agent(1)]]])('%s: an Agent posted by a form drawn before the roster shrank is refused, not dropped (blind P2)', async (_n, installed) => {
    serve(stored(), installed);
    expect(await save({ ...same, name: 'Renamed', agentRef: 'a9' })).toMatchObject({ status: 400, data: { failure: { field: 'agent' } } });
    expect(updates()).toEqual([]);
  });
});

describe('an unavailable roster never silently drops a chosen Agent', () => {
  const failRoster = (schedule: unknown) => {
    serve(schedule, []);
    const inner = request.getMockImplementation()!;
    request.mockImplementation(async (q: string, v: unknown) => { if (q === APP_INSTALLED_AGENTS_QUERY) throw new Error('roster down'); return inner(q, v); });
  };
  it('a rename that carries an Agent choice is refused as retryable and writes nothing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    failRoster(stored({ agentId: 'a1' }));
    const r = await save({ ...same, name: 'Renamed', agentRef: 'a2' });
    expect(r).toMatchObject({ status: 503, data: { failure: { field: 'agent', message: expect.stringMatching(/try again/i) } } });
    expect(updates()).toEqual([]);
    warn.mockRestore();
  });
  it('an Agent-only edit is refused, not answered "nothing to change"', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    failRoster(stored());
    expect(await save({ ...same, agentRef: 'a2' })).toMatchObject({ status: 503 });
    warn.mockRestore();
  });
  it.each([['a withheld roster (appAgents null)', { app: { id: 'app-1', appAgents: null } }], ['a missing App', { app: null }]])('%s with an Agent posted: refused, nothing written', async (_n, answer) => {
    serve(stored({ agentId: 'a1' }), []);
    const inner = request.getMockImplementation()!;
    request.mockImplementation(async (q: string, v: unknown) => (q === APP_INSTALLED_AGENTS_QUERY ? answer : inner(q, v)));
    expect(await save({ ...same, name: 'Renamed', agentRef: 'a2' })).toMatchObject({ status: 503, data: { failure: { field: 'agent' } } });
    expect(updates()).toEqual([]);
  });
  it('with no Agent choice posted the edit goes through as before', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    failRoster(stored({ agentId: 'a1' }));
    await save({ ...same, name: 'Renamed' });
    expect(updates()).toEqual([{ id: 'sch-1', input: { name: 'Renamed' } }]);
    warn.mockRestore();
  });
});

describe('refusals', () => {
  it('RUN_AGENT_REQUIRED shows under the Agent picker in plain words; BOOT_PROMPT_NOT_SET is distinct', async () => {
    serve(stored(), [agent(1), agent(2)], () => { throw gqlError('RUN_AGENT_REQUIRED'); });
    const a = await save({ ...same, name: 'Renamed' });
    expect(a).toMatchObject({ status: 400, data: { failure: { field: 'agent', message: expect.stringMatching(/choose an Agent/i) } } });
    serve(stored(), [], () => { throw gqlError('BOOT_PROMPT_NOT_SET'); });
    const b = await save({ ...same, name: 'Renamed' });
    expect(b).toMatchObject({ status: 400, data: { failure: { message: expect.stringMatching(/no Agent is installed/i) } } });
  });
});

describe('load', () => {
  it('hands the page the Agents to offer, and the stored Agent id rides in the schedule', async () => {
    const { load } = await import('./+page.server');
    serve(stored({ agentId: 'a1' }), [agent(1), agent(2)]);
    const r = (await (load as (e: unknown) => Promise<any>)({ params: { appId: 'app-1', kind: 'schedule', ref: 'sch-1' }, locals })) ;
    expect(r.agents).toEqual([agent(1).agent, agent(2).agent]);
    expect(r.schedule.agentId).toBe('a1');
    serve(stored(), [agent(1)]);
    expect((await (load as (e: unknown) => Promise<any>)({ params: { appId: 'app-1', kind: 'schedule', ref: 'sch-1' }, locals })).agents).toBeNull();
  });
});
