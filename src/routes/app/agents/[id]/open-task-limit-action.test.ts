/**
 * portal#2925 (hadron-server#5769, hrn:node:hadronmemory.com:specs:cor:agt:060:05): the Agent page lets a manager set the open-task limit. The action
 * sends `updateAgent(ref, openTaskLimit)` and nothing else, refuses anything but a whole number from 1 to 100 before any
 * request, shows the server's BAD_USER_INPUT text as it comes back, and the server's refusal for a person who may not
 * manage the Agent is shown as a refused save (the gate is the server's; the page derives none).
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { UPDATE_AGENT_MUTATION, AGENT_QUERY } from '$lib/server/queries';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));
vi.mock('$lib/server/guards', () => ({ requireNonConsumer: vi.fn().mockResolvedValue(undefined) }));

// The page module is large: load it once, outside any case's own timeout.
beforeAll(async () => { await import('./+page.server'); }, 120_000);

beforeEach(() => {
  mockRequest.mockReset();
  mockRequest.mockResolvedValue({ updateAgent: { id: 'agent-1', openTaskLimit: 5 } });
});

async function run(value?: string) {
  const { actions } = await import('./+page.server');
  const fd = new FormData();
  if (value !== undefined) fd.set('openTaskLimit', value);
  return (actions as Record<string, (e: never) => Promise<unknown>>).updateOpenTaskLimit(
    { request: { formData: async () => fd }, params: { id: 'agent-1' }, locals: { token: 'tok' } } as never,
  );
}
const gqlError = (code: string, message: string) => ({ response: { errors: [{ message, extensions: { code } }] } });
const writes = () => mockRequest.mock.calls.filter(([q]) => typeof q === 'string' && q.includes('openTaskLimit') && q.includes('mutation'));

describe('Agent open-task limit action (portal#2925)', () => {
  // blind F1: a body that cannot be parsed is a field-level 400 (and nothing is sent), not a route error.
  it('a body that cannot be parsed answers 400 with the reason and sends nothing', async () => {
    const { actions } = await import('./+page.server');
    const result = (await (actions as Record<string, (e: never) => Promise<unknown>>).updateOpenTaskLimit(
      { request: { formData: async () => { throw new TypeError('Content-Type was not one of "multipart/form-data"'); } }, params: { id: 'agent-1' }, locals: { token: 'tok' } } as never,
    )) as { status: number; data: { openTaskLimitError: string } };
    expect(result.status).toBe(400);
    expect(result.data.openTaskLimitError).toMatch(/whole number from 1 to 100/);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it.each(['1', '5', '100', ' 7 '])('sends %j as a number, with exactly ref and openTaskLimit', async (value) => {
    const result = await run(value);
    expect(writes()).toHaveLength(1);
    expect(writes()[0][1]).toEqual({ ref: 'agent-1', openTaskLimit: Number(value.trim()) });
    expect(result).toEqual({ openTaskLimitSaved: Number(value.trim()) });
  });

  it.each([undefined, '', '  ', '0', '101', '1.5', '-1', '1e2', 'abc', '０５', '1,5'])('refuses %j before any request, with a reason', async (bad) => {
    const result = (await run(bad)) as { status: number; data: { openTaskLimitError: string } };
    expect(result.status).toBe(400);
    expect(result.data.openTaskLimitError).toMatch(/whole number from 1 to 100/);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('shows the server BAD_USER_INPUT text as it comes back', async () => {
    mockRequest.mockRejectedValue(gqlError('BAD_USER_INPUT', 'openTaskLimit must be a whole number from 1 to 100.'));
    const result = (await run('5')) as { status: number; data: { openTaskLimitError: string } };
    expect(result.status).toBe(400);
    expect(result.data.openTaskLimitError).toBe('openTaskLimit must be a whole number from 1 to 100.');
  });

  it('a person who may not manage the Agent: the server refuses and the save shows it', async () => {
    mockRequest.mockRejectedValue(gqlError('FORBIDDEN', 'Forbidden'));
    const result = (await run('5')) as { status: number; data: { openTaskLimitError: string } };
    expect(result.status).toBe(403);
    expect(result.data.openTaskLimitError).toMatch(/owner or an organization admin/);
    expect(result.data).not.toHaveProperty('openTaskLimitSaved');
  });

  it('a transport failure may have committed: marked uncertain, never "Not saved"', async () => {
    mockRequest.mockRejectedValueOnce(new TypeError('fetch failed'));
    const result = (await run('5')) as { status: number; data: { openTaskLimitError: string; uncertain?: boolean } };
    expect(result.status).toBe(502);
    expect(result.data.uncertain).toBe(true);
    expect(result.data.openTaskLimitError).not.toMatch(/not saved|owner|admin/i);
  });

  it('an unrelated settings save sends no openTaskLimit (omitted leaves it as it is)', async () => {
    const { actions } = await import('./+page.server');
    const fd = new FormData();
    for (const [k, v] of Object.entries({ name: 'Agent', urnSlug: 'agent', visibility: 'PUBLIC', systemMemoryId: '' })) fd.set(k, v);
    mockRequest.mockResolvedValue({});
    await actions.update({ request: { formData: async () => fd }, params: { id: 'agent-1' }, locals: { token: 'tok' } } as never);
    const call = mockRequest.mock.calls.find(([q]) => q === UPDATE_AGENT_MUTATION)!;
    expect(call[1]).not.toHaveProperty('openTaskLimit');
    expect(UPDATE_AGENT_MUTATION).not.toContain('openTaskLimit');
  });

  it('the detail query reads the current limit', () => {
    expect(AGENT_QUERY).toContain('openTaskLimit');
  });
});
