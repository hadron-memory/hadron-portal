/**
 * portal#1654 item 2, #2701 — the folded header's toggle names only what it
 * holds: one pin per cell of search x views x columns.
 */
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import TableFrameHarness from '$lib/test/TableFrameHarness.svelte';
import { labelText } from '$lib/test/toggleLabel';

const toggle = (props: Record<string, unknown>) =>
  render(TableFrameHarness as never, { props: props as never }).body.split('data-testid="table-header-toggle"')[1].split('</button>')[0];

const label = (props: { showSearch: boolean; showViews: boolean; showColumns: boolean }) => labelText(toggle(props));

describe('TableFrame toggle label', () => {
  it('says "Search, views & columns" when it holds all three (the default)', () => {
    expect(labelText(toggle({}))).toBe('Search, views & columns');
    expect(label({ showSearch: true, showViews: true, showColumns: true })).toBe('Search, views & columns');
  });
  it('says "Views & columns" when search is off', () => {
    expect(label({ showSearch: false, showViews: true, showColumns: true })).toBe('Views & columns');
  });
  it('says "Search & columns" when there are no saved views', () => {
    expect(label({ showSearch: true, showViews: false, showColumns: true })).toBe('Search & columns');
  });
  it('says "Columns" when there is neither search nor views', () => {
    expect(label({ showSearch: false, showViews: false, showColumns: true })).toBe('Columns');
  });
  it('says "Search & views" when there are no columns', () => {
    expect(label({ showSearch: true, showViews: true, showColumns: false })).toBe('Search & views');
  });
  it('says "Search" alone when only search is inside (the Children tab in reorder mode)', () => {
    expect(label({ showSearch: true, showViews: false, showColumns: false })).toBe('Search');
  });
  it('says "Views" alone when only the saved views are inside', () => {
    expect(label({ showSearch: false, showViews: true, showColumns: false })).toBe('Views');
  });
  it('says "Options" for a frame holding no control', () => {
    expect(label({ showSearch: false, showViews: false, showColumns: false })).toBe('Options');
  });
});
