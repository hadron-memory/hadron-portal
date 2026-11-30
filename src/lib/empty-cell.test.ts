import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { EMPTY_CELL, cellText } from './empty-cell';

describe('cellText (#2603): one empty-value rendering for apps and orgs table cells', () => {
  it('renders null, undefined, the empty string and whitespace as the dash', () => {
    for (const v of [null, undefined, '', '   ']) expect(cellText(v)).toBe(EMPTY_CELL);
    expect(EMPTY_CELL).toBe('—');
  });

  it('keeps real values, including false and 0', () => {
    expect(cellText('abc')).toBe('abc');
    expect(cellText(0)).toBe('0');
    expect(cellText(false)).toBe('false');
  });

  it('applies the formatter first and dashes an empty result', () => {
    expect(cellText(5, (v) => `#${v}`)).toBe('#5');
    expect(cellText('x', () => '')).toBe(EMPTY_CELL);
  });
});

// The generic fallback cell of each apps/orgs table must go through cellText,
// never print the raw value (a blank for '' and null).
const FILES = [
  'apps/+page.svelte',
  'apps/[appId]/+page.svelte',
  'apps/[appId]/AppChannelsBody.svelte',
  'orgs/+page.svelte',
  'orgs/[id]/apps/+page.svelte',
  'orgs/[id]/agents/+page.svelte',
  'orgs/[id]/memories/+page.svelte',
  'orgs/[id]/channels/+page.svelte',
  'orgs/[id]/sessions/+page.svelte',
  'orgs/[id]/runs/+page.svelte',
  'orgs/[id]/boot-prompt-signing/+page.svelte',
];

describe('apps and orgs table cells use the shared empty rendering (#2603)', () => {
  for (const f of FILES) {
    it(`${f} has no raw cell.getValue() text node`, () => {
      const src = readFileSync(`src/routes/app/${f}`, 'utf8');
      expect(src).toContain("from '$lib/empty-cell'");
      expect(src).not.toMatch(/>\{(?:f \? f\(cell\.getValue\(\)\) : )?\(?cell\.getValue\(\)\)?\}</);
      expect(src).not.toMatch(/cell\.getValue\(\) \?\? '—'/);
      expect(src).not.toMatch(/String\(\(f \? f\(cell\.getValue\(\)\) : cell\.getValue\(\)\) \?\? ''\)/);
    });
  }
});
