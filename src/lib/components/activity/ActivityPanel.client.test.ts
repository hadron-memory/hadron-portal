import { describe, expect, it } from 'vitest';
import { mountComponent } from '$lib/test/mountComponent';
import ActivityPanel from './ActivityPanel.svelte';
import { EVENT_NOT_FOUND } from '$lib/activity/types';

// A urn nothing in the page could compose from its App id and event id.
const event = (id: string, urn: string) => ({
  id, urn, appId: 'app1', type: 'task.started', severity: null, createdAt: '2026-12-01T10:00:00Z',
  taskId: 't1', taskHandle: 'AT0.1', actor: null, actorRunId: null, subjectWorker: null, payload: {},
});
const mount = (view: unknown) => mountComponent(ActivityPanel as never, { view, appId: 'app1' } as never);

describe('ActivityPanel (portal#1949)', () => {
  it('shows every served row with the server urn, and marks the linked one', () => {
    const m = mount({
      kind: 'ok', filter: 'all', selectedId: 'e2', older: null, paged: true,
      events: [event('e1', 'hrn:appevent:acme.com:old-name:e1'), event('e2', 'hrn:appevent:acme.com:old-name:e2')],
    });
    try {
      expect(m.target.querySelectorAll('tbody tr')).toHaveLength(2);
      expect(m.target.textContent).toContain('acme.com:old-name:e1');
      expect([...m.target.querySelectorAll('[aria-current="true"]')].map((r) => r.getAttribute('data-event'))).toEqual(['e2']);
    } finally { m.unmount(); }
  });

  it('shows the one not-found state and no rows', () => {
    const m = mount({ kind: 'event-not-found' });
    try {
      expect(m.target.textContent).toContain(EVENT_NOT_FOUND);
      expect(m.target.querySelector('table')).toBeNull();
    } finally { m.unmount(); }
  });
});
