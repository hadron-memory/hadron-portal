/**
 * portal#1926 — the Agent picker on the schedule form, in a real DOM. It exists only when the page hands the form the
 * Agents of an App with several installed; the choice rides in one hidden field, and an Agent the reader cannot read
 * (or one that is not offered) posts no id at all, so an unrelated edit sends no agentRef.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import ScheduleForm from './ScheduleForm.svelte';
import Harness from './ScheduleFormAgentHarness.svelte';

vi.mock('$app/navigation', () => ({ goto: vi.fn(), invalidateAll: vi.fn(), beforeNavigate: () => {} }));
vi.mock('$app/environment', () => ({ browser: true, dev: false, building: false, version: 'test' }));

let mounted: Mounted<Record<string, unknown>> | null = null;
afterEach(() => { mounted?.unmount(); mounted = null; vi.restoreAllMocks(); });

const A = { id: 'a1', name: 'Alpha', urn: 'hrn:agent:acme.com:alpha' };
const B = { id: 'a2', name: 'Beta', urn: 'hrn:agent:acme.com:beta' };
const initial = { name: '', entryNodeUrn: '', entryName: null, timing: null, timezone: null, agentId: null };
const base = { nodeMemories: { kind: 'ok', value: [] }, submitLabel: 'Create', mode: 'create' };
async function show(props: Record<string, unknown>) {
  const m = mountComponent(ScheduleForm as never, { ...base, initial, ...props } as never) as Mounted<Record<string, unknown>>;
  mounted = m;
  await tick(3);
  return m.target;
}
const agentField = (t: HTMLElement) => t.querySelector<HTMLInputElement>('[name="agentRef"]');
const section = (t: HTMLElement) => t.querySelector('[data-testid="schedule-form-agent"]');
const choose = (t: HTMLElement) => t.querySelector<HTMLButtonElement>('[data-testid="schedule-form-agent-choose"]');

describe('the picker is only for an App with several Agents', () => {
  it.each([[null], [undefined]])('agents %s: no Agent section and no agentRef field', async (agents) => {
    const t = await show({ agents });
    expect(section(t)).toBeNull();
    expect(agentField(t)).toBeNull();
  });
  it('several: a titled section with "None chosen", a Choose… button and an empty agentRef', async () => {
    const t = await show({ agents: [A, B] });
    expect(section(t)!.textContent).toContain('Agent');
    expect(section(t)!.textContent).toContain('None chosen');
    expect(choose(t)!.textContent).toContain('Choose…');
    expect(agentField(t)!.value).toBe('');
  });
});

describe('choosing', () => {
  it('picking an Agent in the dialog posts its id, shows its name with its URN, and tells the page', async () => {
    const onpick = vi.fn();
    const t = await show({ agents: [A, B], onpick });
    click(choose(t));
    const row = document.body.querySelector<HTMLButtonElement>('button[aria-label*="Beta"]');
    expect(row).not.toBeNull();
    click(row);
    await tick(3);
    expect(agentField(t)!.value).toBe('a2');
    expect(section(t)!.textContent).toContain('Beta');
    // The Urn chip splits the URN into segments; read it with the gaps closed.
    expect(section(t)!.textContent!.replace(/\s+/g, '')).toContain('hrn:agent:acme.com:beta');
    expect(choose(t)!.textContent).toContain('Change…');
    expect(onpick).toHaveBeenCalled();
  });
});

describe('create', () => {
  it('an Agent id that is not in this App\'s roster (the App changed under the form) is none chosen, not "cannot read"', async () => {
    const t = await show({ agents: [A, B], initial: { ...initial, agentId: 'from-another-app' } });
    expect(section(t)!.textContent).toContain('None chosen');
    expect(section(t)!.textContent).not.toMatch(/cannot read/i);
    expect(agentField(t)!.value).toBe('');
  });
});

describe('an Agent refusal with no picker still shows', () => {
  it.each([[null], [undefined]])('agents %s: the agent-field failure renders as a form-level alert', async (agents) => {
    const t = await show({ mode: 'edit', submitLabel: 'Save', agents, initial: { ...initial, name: 'Digest' }, failure: { field: 'agent', message: 'No Agent is installed in this App.' } });
    const alert = t.querySelector('[data-testid="schedule-form-agent-failure"]');
    expect(alert?.getAttribute('role')).toBe('alert');
    expect(alert?.textContent).toContain('No Agent is installed in this App.');
  });
  it('with a picker the message shows once, under the picker', async () => {
    const t = await show({ mode: 'edit', submitLabel: 'Save', agents: [A, B], initial: { ...initial, name: 'Digest' }, failure: { field: 'agent', message: 'Choose an Agent.' } });
    expect(t.textContent!.split('Choose an Agent.').length - 1).toBe(1);
  });
});

describe('edit', () => {
  const edit = { mode: 'edit', submitLabel: 'Save' };
  it('seeds the stored Agent and the button says Change…, but an untouched picker posts NO id (a stale form must not revert another editor\'s Agent)', async () => {
    const t = await show({ ...edit, agents: [A, B], initial: { ...initial, name: 'Digest', agentId: 'a1' } });
    expect(section(t)!.textContent).toContain('Alpha');
    expect(choose(t)!.textContent).toContain('Change…');
    expect(agentField(t)!.value).toBe('');
  });
  it('choosing a different Agent posts it; choosing the stored one again posts it too (the server compares with what it holds NOW)', async () => {
    const t = await show({ ...edit, agents: [A, B], initial: { ...initial, name: 'Digest', agentId: 'a1' } });
    click(choose(t));
    click(document.body.querySelector('button[aria-label*="Beta"]'));
    await tick(3);
    expect(agentField(t)!.value).toBe('a2');
    click(choose(t));
    click(document.body.querySelector('button[aria-label*="Alpha"]'));
    await tick(3);
    expect(agentField(t)!.value).toBe('a1');
  });
  it('after a save that moved the stored Agent (no remount), picking the first-loaded Agent again is posted (local F3)', async () => {
    const m = mountComponent(Harness as never, { agents: [A, B], storedAgentId: 'a1' } as never) as Mounted<Record<string, unknown>>;
    mounted = m;
    await tick(3);
    const t = m.target;
    click(choose(t));
    click(document.body.querySelector('button[aria-label*="Beta"]'));
    await tick(3);
    expect(agentField(t)!.value).toBe('a2');
    (m.instance as unknown as { reload: (id: string | null) => void }).reload('a2');
    flushSync();
    await tick(3);
    expect(agentField(t)!.value).toBe('');
    expect(section(t)!.textContent).toContain('Beta');
    click(choose(t));
    click(document.body.querySelector('button[aria-label*="Alpha"]'));
    await tick(3);
    expect(agentField(t)!.value).toBe('a1');
  });
  it('a pick made against an older stored Agent does not revive when the stored Agent returns to it (blind F1)', async () => {
    const m = mountComponent(Harness as never, { agents: [A, B], storedAgentId: 'a1' } as never) as Mounted<Record<string, unknown>>;
    mounted = m;
    await tick(3);
    const t = m.target;
    const reload = (id: string | null) => { (m.instance as unknown as { reload: (id: string | null) => void }).reload(id); flushSync(); };
    click(choose(t));
    click(document.body.querySelector('button[aria-label*="Beta"]'));
    await tick(3);
    reload('a2');
    await tick(3);
    reload('a1');
    await tick(3);
    expect(section(t)!.textContent).toContain('Alpha');
    expect(agentField(t)!.value).toBe('');
  });
  it('a roster refresh that drops the picked Agent still posts the pick, so a rename cannot save without it (blind F2)', async () => {
    const m = mountComponent(Harness as never, { agents: [A, B], storedAgentId: 'a1' } as never) as Mounted<Record<string, unknown>>;
    mounted = m;
    await tick(3);
    const t = m.target;
    click(choose(t));
    click(document.body.querySelector('button[aria-label*="Beta"]'));
    await tick(3);
    expect(agentField(t)!.value).toBe('a2');
    (m.instance as unknown as { setAgents: (a: unknown[]) => void }).setAgents([A]);
    flushSync();
    await tick(3);
    expect(agentField(t)!.value).toBe('a2');
  });
  // portal#2894: a load re-run can hand the mounted form `agents: null` (withheld or unreadable roster).
  it('a roster refresh that nulls the Agent list after a pick still posts the pick (portal#2894)', async () => {
    const m = mountComponent(Harness as never, { agents: [A, B], storedAgentId: 'a1' } as never) as Mounted<Record<string, unknown>>;
    mounted = m;
    await tick(3);
    const t = m.target;
    click(choose(t));
    click(document.body.querySelector('button[aria-label*="Beta"]'));
    await tick(3);
    expect(agentField(t)!.value).toBe('a2');
    (m.instance as unknown as { setAgents: (a: unknown[] | null) => void }).setAgents(null);
    flushSync();
    await tick(3);
    expect(section(t)).toBeNull();
    expect(agentField(t)?.value).toBe('a2');
  });
  it('a roster refresh that nulls the Agent list with no pick posts no id, so a rename cannot revert another editor\'s switch (portal#2894)', async () => {
    const m = mountComponent(Harness as never, { agents: [A, B], storedAgentId: 'a1' } as never) as Mounted<Record<string, unknown>>;
    mounted = m;
    await tick(3);
    (m.instance as unknown as { setAgents: (a: unknown[] | null) => void }).setAgents(null);
    flushSync();
    await tick(3);
    expect(section(m.target)).toBeNull();
    expect(agentField(m.target)?.value ?? '').toBe('');
  });
  it('a legacy schedule with no Agent shows None chosen and posts no id: a rename is not an Agent change', async () => {
    const t = await show({ ...edit, agents: [A, B], initial: { ...initial, name: 'Digest', agentId: null } });
    expect(section(t)!.textContent).toContain('None chosen');
    expect(agentField(t)!.value).toBe('');
  });
  it('a stored Agent the reader cannot read is said so and posts no id', async () => {
    const t = await show({ ...edit, agents: [A, B], initial: { ...initial, name: 'Digest', agentId: 'hidden-agent' } });
    expect(section(t)!.textContent).toMatch(/cannot read/i);
    expect(agentField(t)!.value).toBe('');
  });
});
function click(el: Element | null) { (el as HTMLElement).click(); flushSync(); }
