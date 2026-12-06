/**
 * portal#2396 (blind delta P2): a connect whose result cannot be applied must not
 * leave the hub's switch pending for good.
 */
import { afterEach, expect, it, vi } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';

let submitCallback: ((input: unknown) => unknown) | undefined;
vi.mock('$app/forms', () => ({
  enhance: (_el: HTMLFormElement, cb: (input: unknown) => unknown) => { submitCallback = cb; return { destroy() {} }; },
}));
import Hub from './GoogleConnectHub.svelte';

let mounted: Mounted<Record<string, unknown>> | undefined;
afterEach(() => { mounted?.unmount(); mounted = undefined; });

it('frees the switch again when applying the result rejects', async () => {
  mounted = mountComponent(Hub as never, {
    orgId: 'o1', userId: 'u1', connections: [], ondisconnect: () => {},
  } as never) as Mounted<Record<string, unknown>>;
  await tick(2);
  const button = () => mounted!.target.querySelector<HTMLButtonElement>('[data-testid="google-connect-new"]')!;
  expect(button().getAttribute('aria-disabled')).toBeNull();
  const formData = new FormData();
  formData.set('provider', 'gmail');
  const after = (submitCallback as (i: unknown) => (r: { update: () => Promise<void> }) => Promise<void>)({ formData, cancel: () => {} });
  await tick(2);
  expect(button().getAttribute('aria-disabled')).toBe('true');
  await expect(after({ update: () => Promise.reject(new Error('apply failed')) })).rejects.toThrow();
  await tick(2);
  expect(button().getAttribute('aria-disabled')).toBeNull();
});
