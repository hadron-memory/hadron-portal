// #2789 — the mounted apps grid: an empty cell reads as the dash and its title says no more.
import { describe, expect, it } from 'vitest';
import { mountComponent } from '$lib/test/mountComponent';
import Page from './+page.svelte';

const app = (over: Record<string, unknown>) => ({
  id: 'app-1', name: 'Notes', urn: 'hrn:app:acme.com:notes', appType: 'chat',
  agent: null, description: null, ...over,
});

async function cells(over: Record<string, unknown>) {
  const view = await mountComponent(Page as never, { data: { apps: [app(over)], loadFailed: false } } as never);
  const dashed = [...view.target.querySelectorAll<HTMLElement>('tbody div.truncate')];
  return { view, shown: dashed.map((d) => [d.textContent?.trim(), d.getAttribute('title')]) };
}

describe('apps grid empty cells (#2789)', () => {
  it('renders a null agent and description as the dash with a blank title', async () => {
    const { view, shown } = await cells({});
    expect(shown.filter(([text]) => text === '—')).toEqual([['—', ''], ['—', '']]);
    view.unmount();
  });

  it('gives a whitespace agent or description the dash and a blank title', async () => {
    const { view, shown } = await cells({ agent: { name: '   ' }, description: '  ' });
    expect(shown.filter(([text]) => text === '—')).toEqual([['—', ''], ['—', '']]);
    view.unmount();
  });

  it('titles a real description with its full text', async () => {
    const { view, shown } = await cells({ description: 'Takes notes' });
    expect(shown).toContainEqual(['Takes notes', 'Takes notes']);
    view.unmount();
  });
});
