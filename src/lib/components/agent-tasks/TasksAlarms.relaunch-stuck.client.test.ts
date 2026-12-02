import { describe, expect, it } from 'vitest';
import { mountComponent, tick } from '$lib/test/mountComponent';
import TasksAlarms from './TasksAlarms.svelte';
import type { AgentAlarm } from '$lib/agent-tasks/types';

const worker = { id: 'worker-1', kind: 'WORKER' as const, name: 'Wren', urn: 'hrn:worker:acme.com:team:wren' };
const alarm = (over: Partial<AgentAlarm> = {}): AgentAlarm => ({
  id: 'alarm-1', type: 'alarm.relaunch-stuck', severity: 'ALARM' as const,
  taskId: null, createdAt: '2026-12-01T12:00:00Z', subjectWorker: worker,
  acknowledgedAt: null, acknowledgedBy: null, wakes: [],
  payload: { repair: 'RELAUNCH_REFUSED', repairReason: 'DUPLICATE_AGENT', limitMinutes: 60 }, ...over,
});

async function render(a: AgentAlarm) {
  const m = mountComponent(TasksAlarms, {
    alarms: { kind: 'ok', value: { alarms: [a] } }, filter: 'in-effect', refs: {}, basePath: '/app/apps/a',
  });
  await tick(2);
  return m;
}

describe('task-less relaunch-stuck alarm (portal#2931)', () => {
  it('names the rule, and shows the subject worker with its URN and no task link', async () => {
    const { target, unmount } = await render(alarm());
    try {
      expect(target.textContent).toContain('Relaunch stuck');
      expect(target.textContent).not.toContain('alarm.relaunch-stuck');
      expect(target.textContent).toContain('Wren');
      expect(target.querySelector(`[title="${worker.urn}"]`)).not.toBeNull();
      expect(target.querySelector('a[href*="/tasks/"]')).toBeNull();
    } finally { unmount(); }
  });

  it('3a: shows the repair and its reason', async () => {
    const { target, unmount } = await render(alarm());
    try {
      expect(target.textContent).toContain('Relaunch refused');
      expect(target.textContent).toContain('Another agent is already running there');
    } finally { unmount(); }
  });

  it('3b: CAP_REACHED shows the label only, never "undefined" or "null"', async () => {
    const { target, unmount } = await render(alarm({ payload: { repair: 'CAP_REACHED', repairReason: null, limitMinutes: 60 } }));
    try {
      expect(target.textContent).toContain('Relaunch attempt cap reached');
      expect(target.textContent).not.toMatch(/undefined|null/);
    } finally { unmount(); }
  });

  it('3d/3e: an unknown code and an extra payload string print nowhere', async () => {
    const { target, unmount } = await render(alarm({ payload: { repair: 'RELAUNCH_FAILED', repairReason: 'BRAND_NEW', note: 'leaky free text' } }));
    try {
      expect(target.textContent).toContain('Relaunch failed');
      expect(target.textContent).not.toContain('BRAND_NEW');
      expect(target.textContent).not.toContain('leaky free text');
    } finally { unmount(); }
  });

  it('3f: absent payload renders the row with no repair line and no error', async () => {
    for (const payload of [undefined, null, {}]) {
      const { target, unmount } = await render(alarm({ payload }));
      try {
        expect(target.textContent).toContain('Relaunch stuck');
        expect(target.textContent).not.toMatch(/Relaunch (refused|failed)|undefined/);
      } finally { unmount(); }
    }
  });

  it('4: an open alarm offers Acknowledge, and it is searchable by rule and worker', async () => {
    const { target, unmount } = await render(alarm());
    try {
      const form = target.querySelector('form[method="POST"]');
      expect(form).not.toBeNull();
      expect((form!.querySelector('input[name="eventId"]') as HTMLInputElement).value).toBe('alarm-1');
      expect(target.textContent).toContain('hadron team alarm ack alarm-1');
    } finally { unmount(); }
  });
});
