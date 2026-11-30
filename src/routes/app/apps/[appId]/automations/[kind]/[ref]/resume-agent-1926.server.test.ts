/**
 * portal#1926 (V71, hrn:node:hadronmemory.com:specs:cor:agt:040:10) — re-enabling a legacy schedule that has no Agent in an App with several is refused by
 * the server until an edit names one. The page says so in plain words and points at the edit page's Agent picker; a
 * resume that the server accepts, and every prior refusal, are unchanged.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AGENT_TASKS_APP_QUERY } from '$lib/server/queries';
import { AGENT_SCHEDULES_QUERY, UPDATE_AGENT_SCHEDULE_MUTATION } from '$lib/server/automation-schedule';

const request = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));
const app = { id: 'app-1', name: 'Team', urn: 'hrn:app:acme.com:team', organizationId: null };
const gqlError = (code: string) => ({ response: { errors: [{ message: 'raw server words', extensions: { code } }] } });
const locals = { token: 'tok', user: { id: 'u1' }, impersonation: null };
const row = { id: 'sch-1', name: 'Digest', entryNodeUrn: 'hrn:node:acme.com:m:e', cron: '0 9 * * *', runAt: null, timezone: 'UTC', enabled: false, agentId: null, nextRunAt: null, lastRunAt: null, userId: 'u1', createdBy: 'u1' };

function serve(update: () => unknown) {
  request.mockReset();
  request.mockImplementation(async (q: string) => {
    if (q === AGENT_TASKS_APP_QUERY) return { app };
    if (q === AGENT_SCHEDULES_QUERY) return { agentSchedules: { total: 1, items: [row] } };
    if (q === UPDATE_AGENT_SCHEDULE_MUTATION) return update();
    throw new Error(`unrouted ${q}`);
  });
}
async function resume() {
  const { actions } = await import('./+page.server');
  return (await (actions as Record<string, (e: never) => Promise<unknown>>).resume({ request: new Request('http://localhost/x', { method: 'POST' }), params: { appId: 'app-1', kind: 'schedule', ref: 'sch-1' }, locals } as never)) as { status?: number; data?: Record<string, unknown> } & Record<string, unknown>;
}
beforeEach(() => { request.mockReset(); });

describe('resume', () => {
  it('RUN_AGENT_REQUIRED: plain words that point at the Agent picker, and the page is told to link the edit form', async () => {
    serve(() => { throw gqlError('RUN_AGENT_REQUIRED'); });
    const r = await resume();
    expect(r.status).toBe(400);
    expect(r.data).toMatchObject({ scheduleRefused: true, scheduleNeedsAgent: true });
    expect(String(r.data?.scheduleMessage)).toMatch(/Change it, choose an Agent/i);
    expect(String(r.data?.scheduleMessage)).not.toMatch(/RUN_AGENT_REQUIRED|raw server words/);
  });
  it('BOOT_PROMPT_NOT_SET: a distinct message, and no link to a picker (nothing to pick)', async () => {
    serve(() => { throw gqlError('BOOT_PROMPT_NOT_SET'); });
    const r = await resume();
    expect(r.status).toBe(400);
    expect(String(r.data?.scheduleMessage)).toMatch(/no Agent is installed/i);
    expect(r.data?.scheduleNeedsAgent).toBeUndefined();
  });
  it('a forbidden resume is still the admin message at 403, and an accepted one still resumes', async () => {
    serve(() => { throw gqlError('FORBIDDEN'); });
    expect(await resume()).toMatchObject({ status: 403, data: { scheduleRefused: true } });
    serve(() => ({ updateAgentSchedule: { id: 'sch-1' } }));
    expect(await resume()).toEqual({ scheduleEnabled: true });
  });
  it('an unknown failure is rethrown', async () => {
    serve(() => { throw gqlError('INTERNAL_SERVER_ERROR'); });
    await expect(resume()).rejects.toBeTruthy();
  });
});
