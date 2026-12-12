/** portal#2106 row 1: the options `asTesterManager` accepts, pinned directly. */
import { describe, expect, it, vi } from 'vitest';
import { ORG_LISTED_AGENTS_QUERY, SELF_CAN_MANAGE_QUERY, TESTER_AGENT_QUERY } from '$lib/server/queries';
import { asTesterManager } from './tester-manage';

describe('asTesterManager', () => {
  it('answers a manager by default', async () => {
    const wrapped = asTesterManager(vi.fn());
    expect(await wrapped(SELF_CAN_MANAGE_QUERY)).toEqual({ effectiveAccess: { canManage: true } });
  });

  it('canManage: false answers a non-manager', async () => {
    const wrapped = asTesterManager(vi.fn(), { canManage: false });
    expect(await wrapped(SELF_CAN_MANAGE_QUERY)).toEqual({ effectiveAccess: { canManage: false } });
  });

  it('canManage: null answers a null effectiveAccess', async () => {
    const wrapped = asTesterManager(vi.fn(), { canManage: null });
    expect(await wrapped(SELF_CAN_MANAGE_QUERY)).toEqual({ effectiveAccess: null });
  });

  it("canManage: 'fail' throws upstream 503", async () => {
    const wrapped = asTesterManager(vi.fn(), { canManage: 'fail' });
    await expect(wrapped(SELF_CAN_MANAGE_QUERY)).rejects.toThrow('upstream 503');
  });

  it('never reaches the wrapped request for the manage question', async () => {
    const request = vi.fn();
    await asTesterManager(request, { canManage: false })(SELF_CAN_MANAGE_QUERY);
    expect(request).not.toHaveBeenCalled();
  });

  it("passes the agent lookup and the organization's agents through when visibleAgentIds is empty", async () => {
    const request = vi.fn().mockResolvedValue('passed through');
    expect(await asTesterManager(request)(TESTER_AGENT_QUERY, { v: 1 })).toBe('passed through');
    expect(await asTesterManager(request, { visibleAgentIds: [] })(ORG_LISTED_AGENTS_QUERY, { v: 2 })).toBe('passed through');
    expect(request).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenCalledWith(TESTER_AGENT_QUERY, { v: 1 });
  });

  it("intercepts the agent lookup and the organization's agents, without delegating, when visibleAgentIds is non-empty", async () => {
    const request = vi.fn();
    const manager = asTesterManager(request, { visibleAgentIds: ['a1'] });
    const org = (await manager(ORG_LISTED_AGENTS_QUERY, { ref: 'org-test' })) as { organization: { agents: Array<{ id: string }> } };
    expect(org.organization.agents.map((a) => a.id)).toEqual(['a1']);
    expect(await manager(TESTER_AGENT_QUERY, { ref: 'a1' })).toMatchObject({ agent: { id: 'a1', organizationId: 'org-test' } });
    expect(await manager(TESTER_AGENT_QUERY, { ref: 'other' })).toEqual({ agent: null });
    expect(request).not.toHaveBeenCalled();
  });

  it('passes every other query through with its variables', async () => {
    const request = vi.fn().mockResolvedValue('x');
    expect(await asTesterManager(request, { canManage: 'fail' })('query Other', { a: 1 })).toBe('x');
    expect(request).toHaveBeenCalledWith('query Other', { a: 1 });
  });
});
