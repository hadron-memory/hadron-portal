// portal#3029: the shared ViewToggle mounted alone in real Chromium/Firefox by scripts/test-view-toggle-focus.mjs.
import { mount } from 'svelte';
import ViewToggle from '$lib/components/ViewToggle.svelte';

export function mountViewToggle(target: HTMLElement): void {
  mount(ViewToggle as never, {
    target,
    props: { label: 'Activity view', options: [{ id: 'events', label: 'Events' }, { id: 'usage', label: 'Usage' }], value: 'events', onselect: () => {} } as never,
  });
}
