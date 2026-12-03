/** portal#2925 — the open-task limit control reused for another Agent drops the first Agent's draft and follows the loader. */
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { submitEnhancedWithResult } from '$lib/test/stubs/app-forms';
import { navigationCalls, resetNavigationCalls } from '$lib/test/stubs/app-navigation';
import { beginEnhanced } from '$lib/test/stubs/app-forms';
import AgentOpenTaskLimit from './AgentOpenTaskLimit.svelte';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  resetNavigationCalls();
});
function mountIt(limit: number, agentId = 'agent-a') {
  const props = reactiveProps({ limit, agentId });
  const m = mountComponent(AgentOpenTaskLimit as never, props as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  return { root: m.target, props };
}
const input = (root: HTMLElement) => root.querySelector<HTMLInputElement>('input[name="openTaskLimit"]')!;
const save = (root: HTMLElement) => root.querySelector<HTMLButtonElement>('button[type="submit"]')!;
function type(el: HTMLInputElement, value: string) {
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
}

describe('open-task limit control reused for another Agent (portal#2925)', () => {
  it('drops a draft when the Agent changes, so A\'s number can never post to B', async () => {
    const { root, props } = mountIt(3);
    await tick();
    type(input(root), '40');
    expect(save(root).disabled).toBe(false);
    props.agentId = 'agent-b';
    props.limit = 7;
    flushSync();
    expect(input(root).value).toBe('7');
    expect(save(root).disabled).toBe(true);
  });

  it('after a save, follows the loader to the new value and offers no further Save', async () => {
    const { root, props } = mountIt(3);
    type(input(root), '9');
    await submitEnhancedWithResult(root.querySelector('form')!, { type: 'success', status: 200, data: { openTaskLimitSaved: 9 } });
    flushSync();
    expect(root.querySelector('[role="status"]')!.textContent).toBe('Saved.');
    // blind F4: the component itself asks the page to reload; the loader value below is what that reload would bring.
    expect(navigationCalls.some((c) => c.fn === 'invalidateAll')).toBe(true);
    props.limit = 9;
    flushSync();
    expect(input(root).value).toBe('9');
    expect(save(root).disabled).toBe(true);
  });

  // blind F4: an answer that lands after the page moved to another Agent says nothing about that Agent.
  it('a late answer for the Agent left shows nothing on the new one', async () => {
    const { root, props } = mountIt(3);
    type(input(root), '9');
    const deliver = await beginEnhanced(root.querySelector('form')!);
    props.agentId = 'agent-b';
    props.limit = 7;
    flushSync();
    await deliver({ type: 'success', status: 200, data: { openTaskLimitSaved: 9 } });
    flushSync();
    expect(root.querySelector('[role="status"]')!.textContent).toBe('');
    expect(input(root).value).toBe('7');
  });
});
