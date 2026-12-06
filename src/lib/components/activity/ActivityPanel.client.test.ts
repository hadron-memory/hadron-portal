import { flushSync } from 'svelte';
import { describe, expect, it } from 'vitest';
import { navigationCalls, resetNavigationCalls } from '$lib/test/stubs/app-navigation';
import { mountComponent } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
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

describe('ActivityPanel: filter and paging', () => {
  const ok = (extra: Record<string, unknown> = {}) => ({
    kind: 'ok', filter: 'tasks', selectedId: null, older: 'e1', newer: 'e2', paged: true,
    events: [event('e2', 'u2'), event('e1', 'u1')], ...extra,
  });
  const linkTo = (target: HTMLElement, text: string) => [...target.querySelectorAll('a')].find((a) => a.textContent === text)?.getAttribute('href');

  it('steps newer and older, keeping the kind', () => {
    const m = mount(ok());
    try {
      expect(linkTo(m.target, 'Newer events')).toBe('/app/apps/app1?tab=events&kind=tasks&evAfter=e2');
      expect(linkTo(m.target, 'Older events')).toBe('/app/apps/app1?tab=events&kind=tasks&evBefore=e1');
      expect(linkTo(m.target, 'Show the newest events')).toBe('/app/apps/app1?tab=events&kind=tasks');
    } finally { m.unmount(); }
  });

  it('asks for a chosen kind from the first page', () => {
    resetNavigationCalls();
    const m = mount(ok());
    try {
      const select = m.target.querySelector('select')!;
      select.value = 'alarms';
      select.dispatchEvent(new Event('change', { bubbles: true }));
      flushSync();
      expect(navigationCalls.map((c) => c.args[0])).toEqual(['/app/apps/app1?tab=events&kind=alarms']);
    } finally { m.unmount(); }
  });

  it('announces what is shown after a change, and names the kind when there is nothing', () => {
    const props = reactiveProps({ view: ok() as unknown, appId: 'app1' });
    const m = mountComponent(ActivityPanel as never, props as never);
    try {
      props.view = ok({ filter: 'alarms', events: [], older: null, newer: null });
      flushSync();
      expect(m.target.querySelector('[role="status"]')?.textContent).toContain('Alarms');
      expect(m.target.textContent).toContain('No events to show for Alarms.');
    } finally { m.unmount(); }
  });
});

describe('ActivityPanel: live region (portal#3019)', () => {
  const view = (n: number, filter = 'tasks', from = 0) => ({
    kind: 'ok', filter, selectedId: null, older: null, newer: null, paged: false,
    events: Array.from({ length: n }, (_, i) => event(`e${from + i}`, `u${from + i}`)),
  });
  const status = (target: HTMLElement) => target.querySelector('[role="status"]');

  it('says nothing when the tab first loads', () => {
    const m = mount(view(3));
    try { expect(status(m.target)?.textContent?.trim()).toBe(''); } finally { m.unmount(); }
  });

  it('announces after the view changes, singular for one event', () => {
    const props = reactiveProps({ view: view(3) as unknown, appId: 'app1' });
    const m = mountComponent(ActivityPanel as never, props as never);
    try {
      props.view = view(1, 'alarms');
      flushSync();
      expect(status(m.target)?.textContent?.trim()).toBe('Showing Alarms: 1 event');
      props.view = view(2, 'alarms');
      flushSync();
      expect(status(m.target)?.textContent?.trim()).toBe('Showing Alarms: 2 events');
    } finally { m.unmount(); }
  });

  // #3023 LOCAL/UX P2: a live region speaks a CHANGE; stepping between equal-size pages must still change it.
  it('re-inserts the text on every view change, so equal-size pages are announced', async () => {
    const props = reactiveProps({ view: view(3) as unknown, appId: 'app1' });
    const m = mountComponent(ActivityPanel as never, props as never);
    const region = status(m.target)!;
    let mutations = 0;
    const observer = new MutationObserver((records) => { mutations += records.length; });
    observer.observe(region, { childList: true, characterData: true, subtree: true });
    try {
      props.view = view(3, 'tasks', 10);
      flushSync();
      await Promise.resolve();
      const first = mutations;
      expect(region.textContent?.trim()).toBe('Showing Tasks: 3 events');
      expect(first).toBeGreaterThan(0);
      props.view = view(3, 'tasks', 20);
      flushSync();
      await Promise.resolve();
      expect(mutations).toBeGreaterThan(first);
      const second = mutations;
      props.view = view(3, 'tasks', 20); // same data fetched again: not a change, so not spoken
      flushSync();
      await Promise.resolve();
      expect(mutations).toBe(second);
    } finally { observer.disconnect(); m.unmount(); }
  });

  // #3023 LOCAL/UX delta P2: going back to the view the panel mounted with is a change too.
  it('announces a return to the view the panel mounted with', async () => {
    const props = reactiveProps({ view: view(3, 'all', 0) as unknown, appId: 'app1' });
    const m = mountComponent(ActivityPanel as never, props as never);
    try {
      props.view = view(2, 'alarms', 5);
      flushSync();
      expect(status(m.target)?.textContent?.trim()).toBe('Showing Alarms: 2 events');
      props.view = view(3, 'all', 0);
      flushSync();
      expect(status(m.target)?.textContent?.trim()).toBe('Showing All events: 3 events');
    } finally { m.unmount(); }
  });
});

describe('ActivityPanel: live region speaks the non-ok states (portal#3027)', () => {
  const okView = () => ({
    kind: 'ok', filter: 'tasks', selectedId: null, older: null, newer: null, paged: false,
    events: [event('e1', 'u1'), event('e2', 'u2')],
  });
  const FAILED = 'Activity could not be loaded; try again in a moment.';
  const HIDDEN = 'You don’t have access to this App’s activity.';
  const states = [
    ['A1 failed', { kind: 'failed' }, FAILED],
    ['A2 hidden', { kind: 'hidden' }, HIDDEN],
    ['A3 event-not-found', { kind: 'event-not-found' }, EVENT_NOT_FOUND],
  ] as const;
  const status = (target: HTMLElement) => target.querySelector('[role="status"]') as HTMLElement;
  const mountOk = () => {
    const props = reactiveProps({ view: okView() as unknown, appId: 'app1' });
    return { props, m: mountComponent(ActivityPanel as never, props as never) };
  };

  for (const [name, next, message] of states) {
    it(`${name}: ok → state announces the visible message once`, () => {
      const { props, m } = mountOk();
      try {
        props.view = next;
        flushSync();
        expect(status(m.target).textContent?.trim()).toBe(message);
        const p = [...m.target.querySelectorAll('p')].find((el) => el.textContent?.trim() === message);
        expect(p).toBeTruthy();
        expect(p!.getAttribute('role')).toBeNull();
        expect(p!.getAttribute('aria-live')).toBeNull();
      } finally { m.unmount(); }
    });

    it(`A4 ${name}: first load stays silent`, () => {
      const m = mount(next);
      try { expect(status(m.target).textContent?.trim()).toBe(''); } finally { m.unmount(); }
    });
  }

  it('A5 failed → ok replaces the failure text', () => {
    const { props, m } = mountOk();
    try {
      props.view = { kind: 'failed' };
      flushSync();
      props.view = okView();
      flushSync();
      expect(status(m.target).textContent?.trim()).toBe('Showing Tasks: 2 events');
      expect(status(m.target).textContent).not.toContain('could not be loaded');
    } finally { m.unmount(); }
  });

  it('A6 no duplicate: ok → failed inserts once; the same failed view again adds nothing', async () => {
    const { props, m } = mountOk();
    const region = status(m.target);
    let mutations = 0;
    const observer = new MutationObserver((r) => { mutations += r.length; });
    observer.observe(region, { childList: true, characterData: true, subtree: true });
    try {
      props.view = { kind: 'failed' };
      flushSync();
      await Promise.resolve();
      const first = mutations;
      expect(first).toBeGreaterThan(0);
      props.view = { kind: 'failed' };
      flushSync();
      await Promise.resolve();
      expect(mutations).toBe(first);
    } finally { observer.disconnect(); m.unmount(); }
  });

  it('A7 no stale: failed → hidden replaces exactly; failed → ok → failed speaks again', async () => {
    const { props, m } = mountOk();
    try {
      props.view = { kind: 'failed' };
      flushSync();
      props.view = { kind: 'hidden' };
      flushSync();
      expect(status(m.target).textContent?.trim()).toBe(HIDDEN);
      props.view = okView();
      flushSync();
      props.view = { kind: 'failed' };
      flushSync();
      expect(status(m.target).textContent?.trim()).toBe(FAILED);
    } finally { m.unmount(); }
  });

  it('A8 structure: one persistent status region', () => {
    const { props, m } = mountOk();
    const before = status(m.target);
    try {
      props.view = { kind: 'failed' };
      flushSync();
      expect(m.target.querySelectorAll('[role="status"]')).toHaveLength(1);
      expect(status(m.target)).toBe(before);
    } finally { m.unmount(); }
  });
});
