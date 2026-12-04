import { afterEach, expect, it } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import Banner from './ExchangeErrorBanner.svelte';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); });

it('#2997: every landing shows its banner, so a dismissed error returns after a different landing', async () => {
  const props = reactiveProps<{ params: URLSearchParams }>({ params: new URLSearchParams('exchangeError=access_denied') });
  const m = mountComponent(Banner as never, props as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await tick(3);
  const shown = () => m.target.querySelector('[data-testid=exchange-error]');
  expect(shown()).not.toBeNull();
  m.target.querySelector<HTMLButtonElement>('[data-testid=exchange-error] button')!.click();
  await tick(3);
  expect(shown()).toBeNull();
  props.params = new URLSearchParams('exchangeError=server_error');
  await tick(3);
  expect(shown()).not.toBeNull();
  props.params = new URLSearchParams('exchangeError=access_denied');
  await tick(3);
  expect(shown()).not.toBeNull();
});
