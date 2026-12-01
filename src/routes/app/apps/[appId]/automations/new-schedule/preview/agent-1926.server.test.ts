/** portal#1926 — the preview asks with the same Agent a create would send, and not before one is chosen. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AGENT_TASKS_APP_QUERY, APP_INSTALLED_AGENTS_QUERY } from '$lib/server/queries';
import { PREVIEW_AGENT_SCHEDULE_QUERY } from '$lib/server/automation-schedule';

const request = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));
const app = { id: 'app-1', name: 'Team', urn: 'hrn:app:acme.com:team', organizationId: null };
const agent = (n: number) => ({ agent: { id: `a${n}`, name: `Agent ${n}`, urn: `hrn:agent:acme.com:agent-${n}` } });
const summary = { name: 'x', schedule: null, reads: [], writes: [], tools: [], limits: [], cannotDo: [] };
const gqlError = (code: string) => ({ response: { errors: [{ message: 'raw', extensions: { code } }] } });
const good = { entryNodeUrn: 'hrn:node:acme.com:m:e', zone: 'Europe/Berlin', when: 'daily', time: '09:00' };

function serve(installed: unknown, preview: () => unknown = () => ({ previewAgentSchedule: { outcome: 'ADOPTABLE', reason: null, hash: 'h', summary } })) {
  request.mockReset();
  request.mockImplementation(async (q: string) => {
    if (q === AGENT_TASKS_APP_QUERY) return { app };
    if (q === APP_INSTALLED_AGENTS_QUERY) return { app: { id: 'app-1', appAgents: installed } };
    if (q === PREVIEW_AGENT_SCHEDULE_QUERY) return preview();
    throw new Error(`unrouted ${q}`);
  });
}
async function post(fields: Record<string, string>) {
  const { POST } = await import('./+server');
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.set(k, v);
  const res = (await POST({ request: new Request('http://localhost/x', { method: 'POST', body }), params: { appId: 'app-1' }, locals: { token: 'tok' } } as never)) as Response;
  return res.json();
}
const asked = () => request.mock.calls.find((c) => c[0] === PREVIEW_AGENT_SCHEDULE_QUERY)?.[1];
beforeEach(() => { request.mockReset(); });

describe('preview with several installed Agents', () => {
  it('sends the chosen Agent as agentRef', async () => {
    serve([agent(1), agent(2)]);
    expect((await post({ ...good, agentRef: 'a1' })).state).toBe('ready');
    expect(asked()).toEqual({ input: { appRef: 'app-1', entryNodeUrn: good.entryNodeUrn, cron: '0 9 * * *', timezone: 'Europe/Berlin', agentRef: 'a1' } });
  });
  it('is incomplete until an Agent is chosen: nothing is asked of the server, so Create stays off', async () => {
    serve([agent(1), agent(2)]);
    expect(await post(good)).toEqual({ state: 'incomplete' });
    expect(asked()).toBeUndefined();
  });
  it('an Agent that is not installed is incomplete too', async () => {
    serve([agent(1), agent(2)]);
    expect(await post({ ...good, agentRef: 'elsewhere' })).toEqual({ state: 'incomplete' });
    expect(asked()).toBeUndefined();
  });
});

describe('preview with none or one installed Agent', () => {
  it.each([['none', []], ['one', [agent(1)]]])('%s: asks with no agentRef, even if one is posted', async (_n, installed) => {
    serve(installed);
    expect((await post({ ...good, agentRef: 'a9' })).state).toBe('ready');
    expect('agentRef' in ((asked() as { input: object }).input)).toBe(false);
  });
});

describe('an unavailable roster', () => {
  it('with an Agent posted the preview says the check FAILED (not "choose an Agent") and nothing is asked', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    serve([agent(1), agent(2)]);
    const inner = request.getMockImplementation()!;
    request.mockImplementation(async (q: string, v: unknown) => { if (q === APP_INSTALLED_AGENTS_QUERY) throw new Error('roster down'); return inner(q, v); });
    expect(await post({ ...good, agentRef: 'a1' })).toEqual({ state: 'failed' });
    expect(asked()).toBeUndefined();
    warn.mockRestore();
  });
});

describe('refusals', () => {
  it('RUN_AGENT_REQUIRED and BOOT_PROMPT_NOT_SET are refused in distinct plain words', async () => {
    serve([], () => { throw gqlError('RUN_AGENT_REQUIRED'); });
    const a = await post(good);
    serve([], () => { throw gqlError('BOOT_PROMPT_NOT_SET'); });
    const b = await post(good);
    expect(a).toMatchObject({ state: 'refused', message: expect.stringMatching(/choose an Agent/i) });
    expect(b).toMatchObject({ state: 'refused', message: expect.stringMatching(/no Agent is installed/i) });
    expect(a.message).not.toBe(b.message);
  });
});
