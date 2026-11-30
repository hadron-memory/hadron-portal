import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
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

// Every apps and orgs route file that reads a cell value must go through
// cellText; the scan is whitespace-tolerant and independent of the markup
// around the call, and it covers every .svelte file under the two trees.
const ROUTES = fileURLToPath(new URL('../routes/app/', import.meta.url));

function svelteFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    return e.isDirectory() ? svelteFiles(p) : e.name.endsWith('.svelte') ? [p] : [];
  });
}

const FILES = [...svelteFiles(join(ROUTES, 'apps')), ...svelteFiles(join(ROUTES, 'orgs'))]
  .filter((p) => /\bcell\s*\.\s*getValue\s*\(/.test(readFileSync(p, 'utf8')))
  .sort();

describe('apps and orgs table cells use the shared empty rendering (#2603)', () => {
  it('finds the table files it is meant to guard', () => {
    expect(FILES.length).toBeGreaterThanOrEqual(11);
  });

  for (const file of FILES) {
    it(`${file.slice(ROUTES.length)} reads cell values only through cellText`, () => {
      const src = readFileSync(file, 'utf8');
      expect(src).toMatch(/from\s+'\$lib\/empty-cell'/);
      // A tooltip may read the raw value; nothing else may.
      const rest = src
        .replace(/cellText\(\s*cell\s*\.\s*getValue\s*\(\s*\)/g, '')
        .replace(/title=\{\s*String\(\s*cell\s*\.\s*getValue\s*\(\s*\)[^}]*\}/g, '');
      expect(rest).not.toMatch(/\bcell\s*\.\s*getValue\s*\(/);
    });
  }

  it('the apps list description and agent cells dash through cellText, not || (#2603)', () => {
    const src = readFileSync(join(ROUTES, 'apps/+page.svelte'), 'utf8');
    expect(src).not.toMatch(/\|\|\s*'—'/);
  });
});
