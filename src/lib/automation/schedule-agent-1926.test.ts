import { describe, expect, it } from 'vitest';
import { createScheduleInput, previewScheduleInput, updateScheduleInput, type StoredSchedule } from './schedule-write';
import { refusalText } from './schedule-refusal';

/**
 * portal#1926 (hadron-server#3911, hrn:node:hadronmemory.com:specs:cor:agt:040:10): which Agent a schedule runs. What the portal SENDS: `agentRef` on
 * create and preview only when an Agent was chosen, and on an edit only when the choice differs from the stored one,
 * so an unrelated edit never re-captures the approval pin.
 */
const stored = (over: Partial<StoredSchedule> = {}): StoredSchedule => ({
  id: 's1', name: 'Digest', entryNodeUrn: 'hrn:node:a:b:c', cron: '0 9 * * *', runAt: null, timezone: 'Europe/Berlin', enabled: true, agentId: null, ...over,
});
const base = { appRef: 'app-1', entryNodeUrn: 'hrn:node:a:b:c', zone: 'Europe/Berlin', timing: { kind: 'daily', time: '09:00' } as const };
const form = { name: 'Digest', entryNodeUrn: 'hrn:node:a:b:c', timing: null };

describe('agentRef on create and preview', () => {
  it('create sends the chosen Agent as agentRef', () => {
    expect(createScheduleInput({ ...base, name: 'n', agentRef: 'agent-2' })).toEqual({
      appRef: 'app-1', name: 'n', entryNodeUrn: 'hrn:node:a:b:c', cron: '0 9 * * *', timezone: 'Europe/Berlin', agentRef: 'agent-2',
    });
  });
  it('create with no choice carries no agentRef key at all, so the server default or refusal decides', () => {
    expect('agentRef' in createScheduleInput({ ...base, name: 'n' })).toBe(false);
    expect('agentRef' in createScheduleInput({ ...base, name: 'n', agentRef: '  ' })).toBe(false);
  });
  it('preview carries the same agentRef and still no name', () => {
    expect(previewScheduleInput({ ...base, agentRef: 'agent-2' })).toEqual({
      appRef: 'app-1', entryNodeUrn: 'hrn:node:a:b:c', cron: '0 9 * * *', timezone: 'Europe/Berlin', agentRef: 'agent-2',
    });
    expect('agentRef' in previewScheduleInput(base)).toBe(false);
  });
});

describe('agentRef on update', () => {
  it('naming an Agent on a schedule with none sends agentRef alone', () => {
    expect(updateScheduleInput(stored(), { ...form, agentRef: 'agent-2' })).toEqual({ agentRef: 'agent-2' });
  });
  it('changing the Agent sends agentRef alone', () => {
    expect(updateScheduleInput(stored({ agentId: 'agent-1' }), { ...form, agentRef: 'agent-2' })).toEqual({ agentRef: 'agent-2' });
  });
  it('re-picking the stored Agent is no change: an unchanged schedule sends nothing, agentRef included', () => {
    expect(updateScheduleInput(stored({ agentId: 'agent-1' }), { ...form, agentRef: 'agent-1' })).toEqual({});
    expect(updateScheduleInput(stored(), { ...form, agentRef: '' })).toEqual({});
    expect(updateScheduleInput(stored(), form)).toEqual({});
  });
  it('a rename keeps agentRef out of the update', () => {
    expect(updateScheduleInput(stored({ agentId: 'agent-1' }), { ...form, name: 'Renamed', agentRef: 'agent-1' })).toEqual({ name: 'Renamed' });
  });
});

describe('the two new refusals, in plain words', () => {
  it('RUN_AGENT_REQUIRED says to choose an Agent, never the code', () => {
    for (const op of ['create', 'edit'] as const) {
      const text = refusalText(op, 'agent-required');
      expect(text).toMatch(/several Agents/i);
      expect(text).toMatch(/choose an Agent/i);
      expect(text).not.toMatch(/RUN_AGENT_REQUIRED/);
    }
  });
  it('on re-enable it points the reader at the Agent picker of the edit page', () => {
    expect(refusalText('resume', 'agent-required')).toMatch(/no Agent/i);
    expect(refusalText('resume', 'agent-required')).toMatch(/Change it, choose an Agent/i);
  });
  it('BOOT_PROMPT_NOT_SET is a distinct message: no Agent is installed in the App', () => {
    const text = refusalText('create', 'no-agent-installed');
    expect(text).toMatch(/no Agent is installed/i);
    expect(text).not.toBe(refusalText('create', 'agent-required'));
    expect(text).not.toMatch(/BOOT_PROMPT_NOT_SET/);
    expect(refusalText('resume', 'no-agent-installed')).toMatch(/no Agent is installed/i);
  });
  it('every prior refusal text is unchanged', () => {
    expect(refusalText('create', 'forbidden')).toMatch(/Only an organization admin can create a schedule/);
    expect(refusalText('edit', 'not-found')).toMatch(/not there any more/);
    expect(refusalText('edit', 'invalid')).toMatch(/could not be saved/);
  });
});
