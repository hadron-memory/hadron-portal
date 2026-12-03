/**
 * portal#2925 — the Agent Settings tab's open-task limit, mounted through the page. A manager sees the current value and
 * a sentence on what it does, can set it, cannot save a value outside 1 to 100 (the reason is shown, in an alert), sees
 * the server's refusal beside the control, and a person who does not manage the Agent is offered no control at all.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { resetStubPage } from '$lib/test/stubs/app-stores';
import { submitEnhanced, submitEnhancedWithResult } from '$lib/test/stubs/app-forms';
import Page from './+page.svelte';
import { pageData } from './page-fixture';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  resetStubPage();
});

async function mountSettings(canManage: boolean | undefined, limit = 3) {
  const data = { ...(await pageData('a', null, { openTaskLimit: limit })), canManageAgent: canManage };
  const m = mountComponent(Page as never, { data, form: null } as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await tick();
  [...m.target.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Settings')!.click();
  flushSync();
  return m.target;
}
const input = (root: HTMLElement) => root.querySelector<HTMLInputElement>('form[action="?/updateOpenTaskLimit"] input[name="openTaskLimit"]');
const form = (root: HTMLElement) => root.querySelector<HTMLFormElement>('form[action="?/updateOpenTaskLimit"]')!;
const save = (root: HTMLElement) => form(root).querySelector<HTMLButtonElement>('button[type="submit"]')!;
function type(el: HTMLInputElement, value: string) {
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
}

describe('Agent Settings: open-task limit (portal#2925)', () => {
  it('shows the current value, a sentence on what it does, and Save only for a change', async () => {
    const root = await mountSettings(true, 3);
    expect(input(root)!.value).toBe('3');
    expect(form(root).textContent).toMatch(/open tasks/i);
    expect(save(root).disabled).toBe(true);
    type(input(root)!, '5');
    expect(save(root).disabled).toBe(false);
  });

  // blind F2: the mutation sends a number, so "003" over a saved 3 is no change.
  it('a value that is the saved number written another way is no change', async () => {
    const root = await mountSettings(true, 3);
    type(input(root)!, '003');
    expect(save(root).disabled).toBe(true);
    expect(form(root).querySelector('[role="alert"]')!.hasAttribute('hidden')).toBe(true);
  });

  it('saving a valid value sends it', async () => {
    const root = await mountSettings(true, 3);
    type(input(root)!, '12');
    const { cancelled, formData } = await submitEnhanced(form(root), true);
    expect(cancelled).toBe(false);
    expect(formData.get('openTaskLimit')).toBe('12');
  });

  it.each(['0', '101', '1.5', ''])('%j cannot be saved, and the reason is shown in an alert', async (bad) => {
    const root = await mountSettings(true, 3);
    type(input(root)!, bad);
    expect(save(root).disabled).toBe(true);
    expect((await submitEnhanced(form(root))).cancelled).toBe(true);
    expect(form(root).querySelector('[role="alert"]')!.textContent).toMatch(/whole number from 1 to 100/);
    expect(input(root)!.getAttribute('aria-describedby')).toBeTruthy();
  });

  it('shows the server text beside the control when it refuses', async () => {
    const root = await mountSettings(true, 3);
    type(input(root)!, '5');
    await submitEnhancedWithResult(form(root), { type: 'failure', status: 400, data: { openTaskLimitError: 'openTaskLimit must be a whole number from 1 to 100.' } });
    flushSync();
    expect(form(root).querySelector('[role="alert"]')!.textContent).toBe('openTaskLimit must be a whole number from 1 to 100.');
    expect(input(root)!.value).toBe('5');
  });

  it('a person who does not manage the Agent is offered no control', async () => {
    expect(input(await mountSettings(false))).toBeNull();
    expect(input(await mountSettings(undefined))).toBeNull();
  });
});
