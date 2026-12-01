/**
 * portal#1926 — creating a schedule in an App with 0, 1 or several installed Agents (hrn:node:hadronmemory.com:specs:cor:agt:040:10, V70). With several
 * the choice is required and goes out as agentRef; with none or one the portal sends none and the server decides.
 * The roster is read by the action itself, never taken from the form.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ClientError } from 'graphql-request';
import { AGENT_TASKS_APP_QUERY, APP_INSTALLED_AGENTS_QUERY } from '$lib/server/queries';
import { CREATE_AGENT_SCHEDULE_MUTATION } from '$lib/server/automation-schedule';

const request = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));
vi.mock('$lib/server/node-memories', () => ({ loadNodeMemories: () => Promise.resolve({ kind: 'ok', value: [] }) }));

const app = { id: 'app-1', name: 'Team', urn: 'hrn:app:acme.com:team', organizationId: 'org-1' };
const agent = (n: number) => ({ agent: { id: `a${n}`, name: `Agent ${n}`, urn: `hrn:agent:acme.com:agent-${n}` } });
const refusal = (code: string) => new ClientError({ status: 200, errors: [{ message: 'raw words', extensions: { code } }] } as never, { query: 'mutation X { y }', variables: {} });
const good = { entryNodeUrn: 'hrn:node:acme.com:ops:digest', entryName: 'Daily digest', zone: 'Europe/Berlin', when: 'daily', time: '09:00' };

function serve(installed: unknown, create: () => unknown = () => ({ createAgentSchedule: { id: 'new-1' } })) {
  request.mockReset();
  request.mockImplementation(async (q: string) => {
    if (q === AGENT_TASKS_APP_QUERY) return { app };
    if (q === APP_INSTALLED_AGENTS_QUERY) return { app: { id: 'app-1', appAgents: installed } };
    if (q === CREATE_AGENT_SCHEDULE_MUTATION) return create();
    throw new Error(`unexpected ${q}`);
  });
}
async function submit(entries: Record<string, string>) {
  const { actions } = await import('./+page.server');
  const f = new FormData();
  for (const [k, v] of Object.entries(entries)) f.append(k, v);
  return (actions as { default: (e: unknown) => Promise<unknown> }).default({ request: { formData: async () => f }, params: { appId: 'app-1' }, locals: { token: 'tok' } });
}
const sent = () => request.mock.calls.find((c) => c[0] === CREATE_AGENT_SCHEDULE_MUTATION)?.[1] as { input: Record<string, unknown> } | undefined;
beforeEach(() => { request.mockReset(); });

describe('create with several installed Agents', () => {
  it('sends the chosen Agent as agentRef', async () => {
    serve([agent(1), agent(2)]);
    await expect(submit({ ...good, agentRef: 'a2' })).rejects.toMatchObject({ status: 303 });
    expect(sent()?.input).toEqual({ appRef: 'app-1', name: 'Daily digest', entryNodeUrn: good.entryNodeUrn, cron: '0 9 * * *', timezone: 'Europe/Berlin', agentRef: 'a2' });
  });
  it('requires a choice: none chosen is a 400 on the agent field and nothing is written', async () => {
    serve([agent(1), agent(2)]);
    expect(await submit(good)).toMatchObject({ status: 400, data: { failure: { field: 'agent' } } });
    expect(sent()).toBeUndefined();
  });
  it('refuses an Agent that is not one of the installed ones, and writes nothing', async () => {
    serve([agent(1), agent(2)]);
    expect(await submit({ ...good, agentRef: 'someone-elses' })).toMatchObject({ status: 400, data: { failure: { field: 'agent' } } });
    expect(sent()).toBeUndefined();
  });
});

describe('create with none or one installed Agent: no picker, no agentRef', () => {
  it.each([['none', []], ['one', [agent(1)]], ['a withheld roster', null]])('%s', async (_n, installed) => {
    serve(installed);
    await expect(submit(good)).rejects.toMatchObject({ status: 303 });
    expect('agentRef' in (sent()?.input ?? {})).toBe(false);
  });
  it.each([['none', []], ['one', [agent(1)]]])('%s: an Agent posted by a form drawn before the roster shrank is refused and writes nothing (blind P2)', async (_n, installed) => {
    serve(installed);
    expect(await submit({ ...good, agentRef: 'a9' })).toMatchObject({ status: 400, data: { failure: { field: 'agent' } } });
    expect(sent()).toBeFalsy();
  });
});

describe('an unavailable roster never silently drops a chosen Agent', () => {
  it('a create that posts an Agent while the roster read fails is refused as retryable and writes nothing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    serve([agent(1), agent(2)]);
    const inner = request.getMockImplementation()!;
    request.mockImplementation(async (q: string, v: unknown) => { if (q === APP_INSTALLED_AGENTS_QUERY) throw new Error('roster down'); return inner(q, v); });
    expect(await submit({ ...good, agentRef: 'a2' })).toMatchObject({ status: 503, data: { failure: { field: 'agent', message: expect.stringMatching(/try again/i) } } });
    expect(sent()).toBeUndefined();
    warn.mockRestore();
  });
});

describe('the server\'s refusals, in plain words', () => {
  it('RUN_AGENT_REQUIRED (the roster read failed, the server still knows) says to choose an Agent', async () => {
    serve(null, () => { throw refusal('RUN_AGENT_REQUIRED'); });
    const r = (await submit(good)) as { status: number; data: { failure: { field: string; message: string } } };
    expect(r.status).toBe(400);
    expect(r.data.failure.message).toMatch(/choose an Agent/i);
    expect(r.data.failure.message).not.toMatch(/RUN_AGENT_REQUIRED|raw words/);
  });
  it('BOOT_PROMPT_NOT_SET says no Agent is installed: a distinct message', async () => {
    serve([], () => { throw refusal('BOOT_PROMPT_NOT_SET'); });
    const r = (await submit(good)) as { status: number; data: { failure: { message: string } } };
    expect(r.status).toBe(400);
    expect(r.data.failure.message).toMatch(/no Agent is installed/i);
  });
  it('a non-admin refusal is still the admin message, and an unknown code is rethrown', async () => {
    serve([], () => { throw refusal('FORBIDDEN'); });
    expect(await submit(good)).toMatchObject({ status: 403, data: { failure: { field: 'create' } } });
    serve([], () => { throw refusal('INTERNAL_SERVER_ERROR'); });
    await expect(submit(good)).rejects.toBeInstanceOf(ClientError);
  });
});

describe('load', () => {
  it('hands the page the Agents to offer: several, else null', async () => {
    const { load } = await import('./+page.server');
    serve([agent(1), agent(2)]);
    const several = (await (load as (e: unknown) => Promise<{ agents: unknown }>)({ params: { appId: 'app-1' }, locals: { token: 'tok' } })).agents;
    expect(several).toEqual([agent(1).agent, agent(2).agent]);
    serve([agent(1)]);
    expect((await (load as (e: unknown) => Promise<{ agents: unknown }>)({ params: { appId: 'app-1' }, locals: { token: 'tok' } })).agents).toBeNull();
  });
});
