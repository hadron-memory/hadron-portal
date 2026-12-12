/**
 * portal#3092 — the "Alarms in effect" block on the task page. Peter's UX decision: only when one is
 * in effect, named by type, the worker it concerns and when it was raised; a failed read says so with
 * a Retry, never nothing; an alarm that left effect is simply not listed, and none is ever called
 * acknowledged or resolved here (only `acknowledgedAt` means acknowledged).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import TaskAlarmsInEffect from './TaskAlarmsInEffect.svelte';

const mounted: Mounted<any>[] = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); });
const alarm = (i: number, over: Record<string, unknown> = {}) => ({
  id: `a${i}`, type: 'stall.no-progress', severity: 'ALARM', taskId: 't1', createdAt: '2026-12-12T08:00:00Z',
  subjectWorker: { id: 'w1', kind: 'WORKER', name: 'Dara', urn: 'hrn:worker:acme.com:team:dara' },
  acknowledgedAt: null, acknowledgedBy: null, wakes: [], ...over,
});
async function mount(read: unknown, onretry = vi.fn()) {
  const m = mountComponent(TaskAlarmsInEffect as never, { read, onretry } as never) as Mounted<any>;
  mounted.push(m); await tick(4); return { m, onretry };
}
const text = (m: Mounted<any>) => m.target.textContent ?? '';

describe('alarms in effect block', () => {
  it('none in effect: nothing at all, no heading and no "none" line', async () => {
    const { m } = await mount({ kind: 'ok', value: { alarms: [], hasMore: false } });
    expect(text(m).trim()).toBe('');
    expect(m.target.querySelector('h2')).toBeNull();
  });

  it('lists each by type, the worker it concerns and when it was raised', async () => {
    const { m } = await mount({ kind: 'ok', value: { alarms: [alarm(1), alarm(2, { type: 'stall.not-started', subjectWorker: null })], hasMore: false } });
    expect(m.target.querySelector('h2')!.textContent).toMatch(/Alarms in effect/);
    expect(text(m)).toContain('No progress');
    expect(text(m)).toContain('Not started');
    expect(text(m)).toContain('Dara');
    expect(text(m)).toContain('hrn:worker:acme.com:team:dara'); // the worker, with its URN beside it
    expect(text(m)).toMatch(/Raised/);
    expect(m.target.querySelectorAll('li')).toHaveLength(2);
  });

  it('never calls an alarm acknowledged or resolved', async () => {
    const { m } = await mount({ kind: 'ok', value: { alarms: [alarm(1)], hasMore: false } });
    expect(text(m)).not.toMatch(/acknowledged|resolved|ended|cleared/i);
  });

  it('hasMore: says that more are in effect than are shown', async () => {
    const { m } = await mount({ kind: 'ok', value: { alarms: [alarm(1)], hasMore: true } });
    expect(text(m)).toMatch(/More alarms are in effect than shown/);
    const none = await mount({ kind: 'ok', value: { alarms: [alarm(1)], hasMore: false } });
    expect(text(none.m)).not.toMatch(/More alarms/);
  });

  it('a failed read says so with a Retry, and Retry asks the page to read again', async () => {
    const { m, onretry } = await mount({ kind: 'failed' });
    const alert = m.target.querySelector('[role=alert]')!;
    expect(alert.textContent).toMatch(/Couldn’t load the alarms in effect/);
    const retry = [...alert.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Try again') as HTMLButtonElement;
    expect(retry).toBeTruthy();
    retry.click();
    expect(onretry).toHaveBeenCalledTimes(1);
  });

  it('a non-participant sees nothing here: the page already says so', async () => {
    const { m } = await mount({ kind: 'not-participant' });
    expect(text(m).trim()).toBe('');
  });
});
