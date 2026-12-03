/** portal#2925 — the open-task limit control reused for another Agent drops the first Agent's draft and follows the loader. */
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { submitEnhancedWithResult } from '$lib/test/stubs/app-forms';
import { resetNavigationCalls } from '$lib/test/stubs/app-navigation';
import AgentOpenTaskLimit from './AgentOpenTaskLimit.svelte';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  resetNavigationCalls();
});
function mountIt(limit: number, ownerId = 'agent-a') {
  const props = reactiveProps({ limit, ownerId });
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
    props.ownerId = 'agent-b';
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
    props.limit = 9;
    flushSync();
    expect(input(root).value).toBe('9');
    expect(save(root).disabled).toBe(true);
  });
});
