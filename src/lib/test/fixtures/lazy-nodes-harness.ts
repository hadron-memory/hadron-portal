// portal#1700: mounts the real LazyNodesBrowser for scripts/test-nodes-tab-lazy.mjs.
// Loaded through Vite so `$lib` and the component's Svelte compile apply. Real Chromium is the
// point: windowing, scrolling and the 390px layout are things jsdom does not compute.
import { mount } from 'svelte';
import LazyNodesBrowser from '$lib/components/LazyNodesBrowser.svelte';

// portal#2838: `schema` is the memory's Memory.schema, for the object type choice and property columns.
export function mountLazyNodes(target: HTMLElement, memoryId: string, schema: unknown = null) {
  return mount(LazyNodesBrowser as never, { target, props: { memoryId, schema } as never });
}
